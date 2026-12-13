import Link from "next/link";
import { useRouter } from "next/navigation";

import { Minimize2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ProjectWorkspace } from "@/lib/api/services/fetch-workspaces";

import { workspaceUrl } from "../workspace-links";
import { runHref } from "./dossier-list";
import { NeedsYou } from "./run-home";
import { useWorkspaceRuns } from "./use-workspace-runs";

export function RunExplorer({
  workspace,
  workspaces,
  siblings,
  currentId,
  exit,
}: {
  workspace: ProjectWorkspace;
  workspaces: readonly ProjectWorkspace[];
  siblings: readonly ProjectWorkspace[];
  currentId: string;
  exit: () => void;
}) {
  const router = useRouter();
  const projectId = workspace.project_id;
  const { runs } = useWorkspaceRuns({ projectId, workspace, runs: siblings, hideId: null });
  const inputs = [
    ...new Set(runs.flatMap((r) => (r.named ? [r.named.datasetName] : r.versionId ? [r.versionId] : []))),
  ];
  return (
    <div className="flex flex-col gap-2 border-b p-3 text-xs">
      <div className="flex items-center justify-between gap-1">
        <Select value={workspace.id} onValueChange={(value) => router.push(workspaceUrl(projectId, value))}>
          <SelectTrigger size="sm" aria-label="Switch workspace" className="min-w-0 max-w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            <SelectGroup>
              {workspaces
                .filter((w) => w.kind === "data")
                .map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon-sm" aria-label="Exit full screen" onClick={exit}>
          <Minimize2 />
        </Button>
      </div>
      <Link className="hover:underline" href={workspaceUrl(projectId, workspace.id)}>
        Workspace home
      </Link>
      <strong>Needs you</strong>
      <NeedsYou runs={runs} />
      {inputs.length > 0 && (
        <>
          <strong>Datasets in use</strong>
          {inputs.map((i) => (
            <span key={i} className="truncate">
              {i}
            </span>
          ))}
        </>
      )}
      <strong>Runs</strong>
      {runs
        .filter((r) => r.run.id !== currentId)
        .map((r) => (
          <Link key={r.run.id} href={runHref(r)} className="truncate hover:underline">
            {r.tag} · {r.title}
          </Link>
        ))}
      <strong className="truncate">{runs.find((r) => r.run.id === currentId)?.title}</strong>
    </div>
  );
}
