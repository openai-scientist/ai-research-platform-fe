"use client";

import { type FormEvent, useState } from "react";

import { useRouter } from "next/navigation";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { ArrowRight, Check, ChevronsUpDown, Database, HelpCircle } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { invalidateHswWorkspace } from "@/hooks/use-hsw-workflow";
import { useCreateWorkspaceMutation, useWorkspacesQuery, workspacesKey } from "@/hooks/use-workspaces-query";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";
import { hswApi } from "@/lib/api/services/hsw";

import { workspaceUrl } from "./workspace-links";

const QUESTION_STEPS = ["Workspace & data", "Problem & scope", "Review & open"] as const;
const NO_DATA_WS = "__none__";
const LITERATURE = "__literature__";

export function CreateQuestionWorkspaceDialog({
  projectId,
  open,
  onOpenChange,
  onCreated,
}: {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (workspace: ProjectWorkspace) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const create = useCreateWorkspaceMutation(projectId);
  const workspacesQuery = useWorkspacesQuery(projectId);

  const dataWorkspaces = (workspacesQuery.data ?? []).filter((w) => w.kind === "data");

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [name, setName] = useState("");
  const [linkedDataWsId, setLinkedDataWsId] = useState<string>(NO_DATA_WS);
  const [dataPickerOpen, setDataPickerOpen] = useState(false);
  const [problem, setProblem] = useState("");
  const [scope, setScope] = useState("");
  const [decisionUse, setDecisionUse] = useState("");
  const [ifA, setIfA] = useState("");
  const [ifB, setIfB] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const selectedDataWs = dataWorkspaces.find((w) => w.id === linkedDataWsId) ?? null;

  const startingPoint = selectedDataWs?.name ?? (linkedDataWsId === LITERATURE ? "Literature first" : "Decide later");
  const reference = selectedDataWs
    ? `Requested data workspace: ${selectedDataWs.name} (${selectedDataWs.id})`
    : linkedDataWsId === LITERATURE
      ? "Start with a literature review."
      : "";
  const studyScope = [scope.trim(), reference].filter(Boolean).join("\n");

  const reset = () => {
    setStep(0);
    setDir(1);
    setName("");
    setLinkedDataWsId(NO_DATA_WS);
    setDataPickerOpen(false);
    setProblem("");
    setScope("");
    setDecisionUse("");
    setIfA("");
    setIfB("");
    setSubmitting(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  };

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };

  const canAdvanceStep0 = name.trim().length > 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || !name.trim()) return;
    setSubmitting(true);
    try {
      const ws = await create.mutateAsync({ kind: "question", name: name.trim() });

      if (problem.trim() || studyScope) {
        await hswApi.saveIntake(projectId, ws.id, { problem: problem.trim(), scope: studyScope });
      }
      if (decisionUse.trim() && ifA.trim() && ifB.trim()) {
        await hswApi.savePurpose(projectId, ws.id, {
          use: decisionUse.trim(),
          if_a: ifA.trim(),
          if_b: ifB.trim(),
          same_action: false,
        });
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: workspacesKey(projectId) }),
        invalidateHswWorkspace(queryClient, projectId, ws.id),
      ]);

      toast.success("Hypothesis workspace created", { description: ws.name });
      reset();
      onOpenChange(false);
      onCreated?.(ws);
      router.push(workspaceUrl(projectId, ws.id));
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Could not create Hypothesis workspace.");
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <form onSubmit={handleSubmit} className="flex flex-col">
          {/* Header + 3-step horizontal stepper matching New Data workspace */}
          <DialogHeader className="border-b px-6 pt-5 pb-0">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                <HelpCircle className="size-4.5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-base">New Hypothesis workspace</DialogTitle>
                <DialogDescription className="text-xs">
                  Describe your data needs, frame your research problem, and open Run #001 ready for hypothesis
                  formulation.
                </DialogDescription>
              </div>
            </div>

            <ol className="mt-4 grid grid-cols-3 gap-2" aria-label="Workspace setup steps">
              {QUESTION_STEPS.map((label, idx) => {
                const done = idx < step;
                const active = idx === step;
                return (
                  <li key={label} className="flex flex-col">
                    <button
                      type="button"
                      disabled={submitting || (idx > 0 && !canAdvanceStep0)}
                      onClick={() => go(idx)}
                      className={cn(
                        "flex items-center gap-2 pb-2.5 text-left text-xs transition-colors disabled:opacity-50",
                        active
                          ? "border-b-2 border-foreground font-medium text-foreground"
                          : done
                            ? "border-b-2 border-emerald-600/60 text-foreground/80 hover:text-foreground"
                            : "border-b-2 border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <span
                        className={cn(
                          "grid size-5 shrink-0 place-items-center rounded-full border font-mono text-[11px]",
                          done
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : active
                              ? "border-foreground text-foreground"
                              : "border-border text-muted-foreground",
                        )}
                      >
                        {done ? <Check className="size-3" strokeWidth={2.5} aria-hidden /> : idx + 1}
                      </span>
                      <span className="truncate">{label}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </DialogHeader>

          {/* Animated step body */}
          <div className="min-h-[17rem] max-h-[65vh] overflow-y-auto px-6 py-5">
            <AnimatePresence mode="wait" initial={false}>
              {step === 0 && (
                <motion.div
                  key="step-0"
                  initial={{ opacity: 0, x: dir * 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: dir * -16 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                >
                  <FieldGroup className="gap-5">
                    <Field>
                      <FieldLabel htmlFor="qws-name">Workspace name</FieldLabel>
                      <Input
                        id="qws-name"
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g., Loan Approval Hypothesis Study"
                        className="w-full"
                      />
                    </Field>

                    <Field>
                      <FieldLabel>Research starting point</FieldLabel>
                      <FieldDescription>
                        Choose a workspace to reference in the study scope or start with the literature. This does not
                        pin a Data Card. Check the actual data link in Context.
                      </FieldDescription>
                      <Popover open={dataPickerOpen} onOpenChange={setDataPickerOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            role="combobox"
                            aria-expanded={dataPickerOpen}
                            className="w-full justify-between font-normal"
                          >
                            <span className="flex min-w-0 items-center gap-2 truncate">
                              <Database className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                              <span className="truncate">{startingPoint}</span>
                            </span>
                            <ChevronsUpDown className="size-3.5 shrink-0 opacity-50" aria-hidden />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
                          <Command>
                            <CommandInput placeholder="Search data workspaces…" />
                            <CommandList>
                              <CommandEmpty>No matching data workspace.</CommandEmpty>
                              <CommandGroup>
                                <CommandItem
                                  value="decide-later"
                                  onSelect={() => {
                                    setLinkedDataWsId(NO_DATA_WS);
                                    setDataPickerOpen(false);
                                  }}
                                >
                                  <span className="truncate">Decide later</span>
                                  {linkedDataWsId === NO_DATA_WS && <Check className="ml-auto size-4" aria-hidden />}
                                </CommandItem>
                                <CommandItem
                                  value="literature-first"
                                  onSelect={() => {
                                    setLinkedDataWsId(LITERATURE);
                                    setDataPickerOpen(false);
                                  }}
                                >
                                  Literature first
                                  {linkedDataWsId === LITERATURE && <Check className="ml-auto size-4" aria-hidden />}
                                </CommandItem>
                                {dataWorkspaces.map((dw) => (
                                  <CommandItem
                                    key={dw.id}
                                    value={dw.name}
                                    onSelect={() => {
                                      setLinkedDataWsId(dw.id);
                                      if (!name.trim()) setName(`${dw.name} · Hypothesis`);
                                      setDataPickerOpen(false);
                                    }}
                                  >
                                    <span className="truncate">{dw.name}</span>
                                    {linkedDataWsId === dw.id && <Check className="ml-auto size-4" aria-hidden />}
                                  </CommandItem>
                                ))}
                              </CommandGroup>
                            </CommandList>
                          </Command>
                        </PopoverContent>
                      </Popover>
                    </Field>
                  </FieldGroup>
                </motion.div>
              )}

              {step === 1 && (
                <motion.div
                  key="step-1"
                  initial={{ opacity: 0, x: dir * 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: dir * -16 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                >
                  <FieldGroup className="gap-4">
                    <Field>
                      <FieldLabel htmlFor="qws-problem">Research problem</FieldLabel>
                      <FieldDescription>
                        Describe the phenomenon or operational decision this study will investigate.
                      </FieldDescription>
                      <Textarea
                        id="qws-problem"
                        rows={3}
                        value={problem}
                        onChange={(e) => setProblem(e.target.value)}
                        placeholder="e.g., Determine which pre-decision applicant attributes predict loan approval without leaking post-decision fields."
                      />
                    </Field>

                    <Field>
                      <FieldLabel htmlFor="qws-scope">Scope &amp; boundaries</FieldLabel>
                      <Input
                        id="qws-scope"
                        value={scope}
                        onChange={(e) => setScope(e.target.value)}
                        placeholder="e.g., Retail loan applicants 2024–2025, grouped by customer_id"
                        className="w-full"
                      />
                    </Field>

                    <div className="flex flex-col gap-2.5 rounded-lg border bg-muted/20 p-3.5">
                      <span className="font-medium text-xs text-foreground">Decision stakes (optional)</span>
                      <Input
                        value={decisionUse}
                        onChange={(e) => setDecisionUse(e.target.value)}
                        placeholder="Decision informed (e.g., Automated credit screening rules)"
                        className="w-full bg-background text-xs"
                      />
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <Input
                          value={ifA}
                          onChange={(e) => setIfA(e.target.value)}
                          placeholder="If answer A → action…"
                          className="w-full bg-background text-xs"
                        />
                        <Input
                          value={ifB}
                          onChange={(e) => setIfB(e.target.value)}
                          placeholder="If answer B → different action…"
                          className="w-full bg-background text-xs"
                        />
                      </div>
                    </div>
                  </FieldGroup>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="step-2"
                  initial={{ opacity: 0, x: dir * 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: dir * -16 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  className="flex flex-col gap-4"
                >
                  <div className="rounded-lg border bg-muted/20 p-4">
                    <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                      <div>
                        <dt className="text-[11px] text-muted-foreground uppercase tracking-wider">Workspace</dt>
                        <dd className="mt-0.5 font-medium text-foreground">{name.trim()}</dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-muted-foreground uppercase tracking-wider">Starting point</dt>
                        <dd className="mt-0.5 font-medium text-foreground">{startingPoint}</dd>
                      </div>
                      <div className="sm:col-span-2">
                        <dt className="text-[11px] text-muted-foreground uppercase tracking-wider">Research problem</dt>
                        <dd className="mt-0.5 text-foreground/90 leading-relaxed">
                          {problem.trim() || "Not specified yet (can be framed inside the workspace)."}
                        </dd>
                      </div>
                      {studyScope && (
                        <div className="sm:col-span-2">
                          <dt className="text-[11px] text-muted-foreground uppercase tracking-wider">Scope</dt>
                          <dd className="mt-0.5 font-mono text-[11.5px] text-muted-foreground">{studyScope}</dd>
                        </div>
                      )}
                    </dl>
                  </div>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    Creating this workspace opens Question Studio with all 7 phases (Context → Question → Literature →
                    Synthesis → Hypothesis → Critique → Handoff) ready for your first run.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Footer matching New Data workspace */}
          <DialogFooter className="m-0 flex-row items-center justify-between border-t bg-muted/40 px-6 py-3.5 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => (step === 0 ? handleOpenChange(false) : go(step - 1))}
            >
              {step === 0 ? "Cancel" : "Back"}
            </Button>

            <div className="flex items-center gap-3">
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                Step {step + 1} of {QUESTION_STEPS.length}
              </span>
              {step < QUESTION_STEPS.length - 1 ? (
                <Button type="button" size="sm" disabled={step === 0 && !canAdvanceStep0} onClick={() => go(step + 1)}>
                  Next: {QUESTION_STEPS[step + 1]}
                  <ArrowRight data-icon="inline-end" />
                </Button>
              ) : (
                <Button type="submit" size="sm" disabled={submitting || !canAdvanceStep0}>
                  {submitting && <Spinner data-icon="inline-start" />}
                  {submitting ? "Creating workspace…" : "Create & open workspace"}
                </Button>
              )}
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
