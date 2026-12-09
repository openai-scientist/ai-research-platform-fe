import { Check, GitBranch, TriangleAlert } from "lucide-react";

import { TonePill } from "./tone-pill";
import { shortHash, type VersionNode, versionLabel } from "./treat-model";

/** Compact vertical tree of clean versions: parent nesting, recipe length, hash, stale and current marks. */
export function VersionTree({ nodes }: { nodes: VersionNode[] }) {
  return (
    <ol className="flex flex-col" aria-label="Clean versions">
      {nodes.map((node) => {
        const { version } = node;
        return (
          <li
            key={version.id}
            style={{ paddingLeft: `${Math.min(node.depth, 4) * 18}px` }}
            className="relative min-w-0"
          >
            <div className="flex min-w-0 flex-col gap-1 border-border border-l-2 py-2 pl-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1 font-medium text-sm">
                  <GitBranch className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  {versionLabel(version)}
                </span>
                {node.isCurrent && (
                  <TonePill tone="done">
                    <Check className="size-3" aria-hidden="true" />
                    Current
                  </TonePill>
                )}
                {node.stale && (
                  <TonePill tone="needs_you">
                    <TriangleAlert className="size-3" aria-hidden="true" />
                    Stale
                  </TonePill>
                )}
                <span className="font-mono text-[11px] text-muted-foreground">#{shortHash(version.tier2_sha256)}</span>
              </div>
              <p className="text-muted-foreground text-xs">
                {node.stepIds.length === 0
                  ? "Layer 1 as taken in, no steps"
                  : `${node.stepIds.length} step${node.stepIds.length === 1 ? "" : "s"} in the recipe`}
                {" · "}
                {version.rows.toLocaleString("en-US")} rows × {version.columns} columns
                {version.outcome ? ` · outcome ${version.outcome}` : ""}
              </p>
              {node.stale && (
                <p className="text-amber-800 text-xs dark:text-amber-300">
                  {node.staleReasons.length} recipe step{node.staleReasons.length === 1 ? " is" : "s are"} no longer
                  approved in the Working Revision. Rebuild this version before relying on it.
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
