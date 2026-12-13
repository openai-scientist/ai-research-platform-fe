"use client";

import { useState } from "react";

import { toast } from "sonner";

import { dswHandoff, dswStepsParamsVersions } from "@/lib/api/services/dsw";

import type { RunItem } from "./dossier-model";

/**
 * Copies the Methods text of the given runs: the sentences the backend writes for each run's latest clean version.
 * A run that has no clean version yet has nothing to cite and is skipped.
 */
export function useExportMethods(projectId: string) {
  const [exporting, setExporting] = useState(false);
  const exportMethods = async (runs: readonly RunItem[]) => {
    if (exporting) return;
    setExporting(true);
    try {
      const blocks: string[] = [];
      for (const run of runs) {
        if (!run.progress?.clean_version) continue;
        const versions = (await dswStepsParamsVersions.listVersions(projectId, run.run.id)).data;
        const latest = versions.reduce<number | null>((n, v) => (n === null || v.number > n ? v.number : n), null);
        if (latest === null) continue;
        const explained = (await dswHandoff.getExplainedHandoff(projectId, run.run.id, latest)).data;
        const text = explained.methods.map((sentence) => sentence.text.trim()).filter(Boolean);
        if (text.length) blocks.push(run.title + "\n" + text.join(" "));
      }
      if (!blocks.length) {
        toast.info("No Methods text yet", {
          description: "It is written once a run has made a clean version of the data.",
        });
        return;
      }
      await navigator.clipboard.writeText(blocks.join("\n\n"));
      toast.success("Methods copied", {
        description: blocks.length === 1 ? "From 1 run" : "From " + blocks.length + " runs",
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export the Methods text.");
    } finally {
      setExporting(false);
    }
  };
  return { exporting, exportMethods };
}
