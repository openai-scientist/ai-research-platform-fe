import { Lock } from "lucide-react";

import { AgentAvatar } from "../../../_components/run-studio/run-bits";
import { AGENTS } from "../../../_components/run-studio/run-meta";

export interface StewardContext {
  /** Dataset version the run reads, "name · vN". */
  version: string | null;
  sealed: boolean;
  /** Locked constraints the run cannot change. */
  locks: readonly string[];
  review: string;
  /** Decisions and approvals waiting for the person in this run. */
  pending: number;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

/** What the run inherited and who is working on it. */
export function StewardContextTab({ context }: { context: StewardContext }) {
  return (
    <dl className="flex flex-col gap-4 p-3.5">
      <Row label="Dataset version in use">{context.version ?? "Not chosen yet"}</Row>
      <Row label="Seal">
        <span className="inline-flex items-center gap-1.5">
          <Lock aria-hidden className="size-3.5" />
          {context.sealed ? "Active. Protected rows stay hidden." : "Not sealed"}
        </span>
      </Row>
      <Row label="Locks">
        {context.locks.length ? (
          <ul className="flex flex-col gap-1">
            {context.locks.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        ) : (
          "No locked constraints"
        )}
      </Row>
      <Row label="Review mode">{context.review}</Row>
      <Row label="Agents">
        <ul className="flex flex-col gap-1.5">
          {(["steward", "skeptic"] as const).map((role) => (
            <li key={role} className="flex items-center gap-2">
              <AgentAvatar agent={role} size="sm" />
              {AGENTS[role].name}
            </li>
          ))}
        </ul>
      </Row>
    </dl>
  );
}
