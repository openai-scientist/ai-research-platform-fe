"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";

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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { showApiError } from "@/hooks/use-api";
import { dataWorkspacesKey } from "@/hooks/use-data-workspaces-query";
import { useDatasetsQuery, useDatasetVersionsQuery } from "@/hooks/use-datasets-query";
import {
  fetchDataAsk,
  jobErrorMessage,
  type ProjectWorkspace,
  type SealMethod,
} from "@/lib/api/services/fetch-data-ask";

/** Where the dialog opens: a new workspace starts at its name; an existing one at the step it still needs. */
export type PrepareStep = "name" | "data" | "seal";

const NO_OUTCOME = "__none__";
const SEAL_METHODS: { value: SealMethod; label: string; hint: string }[] = [
  { value: "random", label: "Random rows", hint: "A random share of the rows is kept aside." },
  { value: "tail_by_order", label: "Last rows by order", hint: "The last rows, in the order they are stored." },
  { value: "by_time", label: "Latest by time", hint: "The most recent rows by a date or time column." },
  { value: "by_group", label: "Whole groups", hint: "Whole groups of rows, such as entire sites or patients." },
  { value: "none", label: "No seal", hint: "Nothing is kept aside; every result stays exploratory." },
];

type Busy = "create" | "checks" | "seal" | null;

export function DataWorkspaceDialog({
  projectId,
  workspace,
  initialStep,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  /** The workspace to prepare; none to create one. */
  workspace: ProjectWorkspace | null;
  initialStep: PrepareStep;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (workspace: ProjectWorkspace) => void;
}) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<ProjectWorkspace | null>(workspace);
  const [step, setStep] = useState<PrepareStep>(initialStep);
  const [name, setName] = useState("");
  const [datasetId, setDatasetId] = useState("");
  const [versionId, setVersionId] = useState("");
  const [outcome, setOutcome] = useState(NO_OUTCOME);
  const [positive, setPositive] = useState("");
  const [method, setMethod] = useState<SealMethod>("random");
  const [percent, setPercent] = useState("30");
  const [sealColumn, setSealColumn] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const datasets = useDatasetsQuery(projectId, { limit: 100 }, { enabled: open && step === "data" });
  const versions = useDatasetVersionsQuery(
    projectId,
    datasetId,
    { limit: 100 },
    { enabled: open && Boolean(datasetId) },
  );
  const versionList = versions.data?.data ?? [];
  const version = versionList.find((item) => item.id === versionId);
  const columns = version?.column_names ?? [];
  const stored = version ? version.storage !== "local" : true;

  const latestVersion = useMemo(
    () => [...versionList].sort((a, b) => b.version_number - a.version_number)[0],
    [versionList],
  );
  // The dataset's latest version is the default pick.
  useEffect(() => {
    if (latestVersion && !versionList.some((item) => item.id === versionId)) setVersionId(latestVersion.id);
  }, [latestVersion, versionList, versionId]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: dataWorkspacesKey(projectId) });

  /** Runs a job to its end; false when it failed or was refused (the reason is already toasted). */
  const runJob = async (kind: "checks" | "seal", start: (id: string) => Promise<{ data: { id: string } }>) => {
    if (!target) return false;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(kind);
    try {
      const started = await start(target.id);
      const job = await fetchDataAsk.waitForJob(projectId, target.id, started.data.id, controller.signal);
      if (job.status === "failed") {
        toast.error(jobErrorMessage(job));
        return false;
      }
      return true;
    } catch (error) {
      if (!controller.signal.aborted) showApiError(error);
      return false;
    } finally {
      setBusy(null);
      void refresh();
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return void toast.error("Name the data workspace.");
    setBusy("create");
    try {
      const created = (await fetchDataAsk.createWorkspace(projectId, trimmed)).data;
      setTarget(created);
      onCreated(created);
      setStep("data");
      void refresh();
    } catch (error) {
      showApiError(error);
    } finally {
      setBusy(null);
    }
  };

  const checks = async (event: FormEvent) => {
    event.preventDefault();
    if (!version) return void toast.error("Choose a dataset and a version.");
    const hasOutcome = outcome !== NO_OUTCOME;
    const done = await runJob("checks", (id) =>
      fetchDataAsk.runChecks(projectId, id, {
        dataset_version_id: version.id,
        outcome: hasOutcome ? outcome : null,
        positive: hasOutcome && positive.trim() ? positive.trim() : null,
      }),
    );
    if (done) setStep("seal");
  };

  const seal = async (event: FormEvent) => {
    event.preventDefault();
    const fraction = Number(percent) / 100;
    if (method !== "none" && !(fraction > 0 && fraction < 1)) return void toast.error("Keep aside between 1% and 99%.");
    if (method !== "none" && method !== "random" && !sealColumn) return void toast.error("Choose a column.");
    const done = await runJob("seal", (id) =>
      fetchDataAsk.seal(projectId, id, {
        method,
        fraction: method === "none" ? 0 : fraction,
        columns: method === "none" || method === "random" ? [] : [sealColumn],
      }),
    );
    if (done) {
      toast.success("Data workspace ready", { description: target?.name });
      onOpenChange(false);
    }
  };

  const working = busy !== null;
  const needsColumn = method !== "none" && method !== "random";
  const methodHint = SEAL_METHODS.find((item) => item.value === method)?.hint;

  return (
    <Dialog open={open} onOpenChange={(next) => (working ? undefined : onOpenChange(next))}>
      <DialogContent className="sm:max-w-lg">
        {step === "name" && (
          <form onSubmit={create} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Create data workspace</DialogTitle>
              <DialogDescription>
                A data workspace holds one dataset version, checked and prepared so you can ask questions about it.
              </DialogDescription>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="data-workspace-name">Name</FieldLabel>
              <Input
                id="data-workspace-name"
                value={name}
                maxLength={120}
                autoComplete="off"
                placeholder="Trial data"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <DialogFooter>
              <Button type="submit" disabled={working}>
                {busy === "create" && <Spinner data-icon="inline-start" />}
                Create and continue
              </Button>
            </DialogFooter>
          </form>
        )}

        {step === "data" && (
          <form onSubmit={checks} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Choose the data</DialogTitle>
              <DialogDescription>
                Pick a dataset version and what the study is about, then run the checks.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="data-workspace-dataset">Dataset</FieldLabel>
                <Select
                  value={datasetId}
                  onValueChange={(value) => {
                    setDatasetId(value);
                    setVersionId("");
                    setOutcome(NO_OUTCOME);
                    setPositive("");
                  }}
                  disabled={working}
                >
                  <SelectTrigger id="data-workspace-dataset" className="w-full">
                    <SelectValue placeholder={datasets.isPending ? "Loading datasets…" : "Choose a dataset"} />
                  </SelectTrigger>
                  <SelectContent>
                    {(datasets.data?.data ?? []).map((dataset) => (
                      <SelectItem key={dataset.id} value={dataset.id}>
                        {dataset.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {datasets.data && datasets.data.data.length === 0 && (
                  <FieldDescription>This project has no datasets yet. Upload one in Datasets first.</FieldDescription>
                )}
              </Field>
              {datasetId && (
                <Field>
                  <FieldLabel htmlFor="data-workspace-version">Version</FieldLabel>
                  <Select value={versionId} onValueChange={setVersionId} disabled={working}>
                    <SelectTrigger id="data-workspace-version" className="w-full">
                      <SelectValue placeholder={versions.isPending ? "Loading versions…" : "Choose a version"} />
                    </SelectTrigger>
                    <SelectContent>
                      {versionList.map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {`Version ${item.version_number} · ${item.original_filename}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!stored && (
                    <FieldDescription>
                      This version stays on the uploader's device. Only versions stored on the platform can be checked.
                    </FieldDescription>
                  )}
                </Field>
              )}
              {version && (
                <>
                  <Field>
                    <FieldLabel htmlFor="data-workspace-outcome">Outcome column</FieldLabel>
                    <Select value={outcome} onValueChange={setOutcome} disabled={working}>
                      <SelectTrigger id="data-workspace-outcome" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_OUTCOME}>No outcome</SelectItem>
                        {columns.map((column) => (
                          <SelectItem key={column} value={column}>
                            {column}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FieldDescription>The column the study is about. Leave it out if there is none.</FieldDescription>
                  </Field>
                  {outcome !== NO_OUTCOME && (
                    <Field>
                      <FieldLabel htmlFor="data-workspace-positive">Positive class (optional)</FieldLabel>
                      <Input
                        id="data-workspace-positive"
                        value={positive}
                        autoComplete="off"
                        placeholder="For a categorical outcome, such as yes"
                        disabled={working}
                        onChange={(event) => setPositive(event.target.value)}
                      />
                    </Field>
                  )}
                </>
              )}
            </FieldGroup>
            <DialogFooter>
              {target && (
                <Button type="button" variant="ghost" disabled={working} onClick={() => setStep("seal")}>
                  Already checked
                </Button>
              )}
              <Button type="submit" disabled={working || !version || !stored}>
                {busy === "checks" && <Spinner data-icon="inline-start" />}
                {busy === "checks" ? "Running checks…" : "Run checks"}
              </Button>
            </DialogFooter>
          </form>
        )}

        {step === "seal" && (
          <form onSubmit={seal} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Keep confirmation rows aside</DialogTitle>
              <DialogDescription>
                A seal sets some rows aside for confirming a result later. After it, Ask your data reads only the
                exploration rows, and each question that reads the outcome counts as one look. A seal is decided once.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="data-workspace-method">Method</FieldLabel>
                <Select value={method} onValueChange={(value) => setMethod(value as SealMethod)} disabled={working}>
                  <SelectTrigger id="data-workspace-method" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SEAL_METHODS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>{methodHint}</FieldDescription>
              </Field>
              {method !== "none" && (
                <Field>
                  <FieldLabel htmlFor="data-workspace-percent">Share kept aside (%)</FieldLabel>
                  <Input
                    id="data-workspace-percent"
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={99}
                    value={percent}
                    disabled={working}
                    onChange={(event) => setPercent(event.target.value)}
                  />
                </Field>
              )}
              {needsColumn && (
                <Field>
                  <FieldLabel htmlFor="data-workspace-seal-column">Column</FieldLabel>
                  {columns.length > 0 ? (
                    <Select value={sealColumn} onValueChange={setSealColumn} disabled={working}>
                      <SelectTrigger id="data-workspace-seal-column" className="w-full">
                        <SelectValue placeholder="Choose a column" />
                      </SelectTrigger>
                      <SelectContent>
                        {columns.map((column) => (
                          <SelectItem key={column} value={column}>
                            {column}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="data-workspace-seal-column"
                      value={sealColumn}
                      autoComplete="off"
                      placeholder="Column name"
                      disabled={working}
                      onChange={(event) => setSealColumn(event.target.value)}
                    />
                  )}
                </Field>
              )}
            </FieldGroup>
            <DialogFooter>
              <Button type="button" variant="ghost" disabled={working} onClick={() => onOpenChange(false)}>
                Skip for now
              </Button>
              <Button type="submit" disabled={working}>
                {busy === "seal" && <Spinner data-icon="inline-start" />}
                {busy === "seal" ? "Sealing…" : "Seal"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
