import type { Design, StudyRecordItem } from "@/lib/api/services/fetch-design";
import type { WorkspaceLinkRecord } from "@/lib/api/services/hsw";

import { standingLink } from "../../workspaces/_components/data-studio/handoff-link";
import { handedMembers } from "./execution-model";

/* Handing a locked design to Execution: hand it on, finish the design run, send it.
   Every part is read from the server, so a failed or reloaded attempt goes on where it stopped. */

/** One object a design run handed on: a family of locked designs. */
export interface Handed {
  objectId: string;
  version: number;
  familyKey: string;
  members: { designId: string; version: number }[];
}

export function handedRecords(records: readonly StudyRecordItem[]): Handed[] {
  const found = new Map<string, Handed>();
  for (const record of records) {
    if (record.kind !== "object.committed" || record.object_kind !== "design.handed" || !record.object_id) continue;
    const data = record.payload.data as
      | { family_key?: string; members?: { design_id: string; version: number }[] }
      | undefined;
    if (!data?.family_key) continue;
    // a later hand-on of the family is a new version of the same object
    found.set(data.family_key, {
      objectId: record.object_id,
      version: record.version ?? 1,
      familyKey: data.family_key,
      members: (data.members ?? []).map((m) => ({ designId: m.design_id, version: m.version })),
    });
  }
  return [...found.values()];
}

/** Whether every object the run handed on is among the records read so far. */
export function allRead(run: { outputs?: unknown }, handed: readonly Handed[]): boolean {
  const made = (run.outputs as { objects?: { id: string; kind: string }[] } | null | undefined)?.objects ?? [];
  return made.every((o) => o.kind !== "design.handed" || handed.some((h) => h.objectId === o.id));
}

export interface RunDesign {
  id: string;
  title: string;
  status: Design["status"];
  version: number;
  /** The family's key, or the design's own id when it was made alone. */
  familyKey: string;
  /** A primary hypothesis of the family that has no design yet. */
  incomplete?: boolean;
  /** When the plan was locked. */
  lockedAt?: string;
}

const OPEN = ["submitted", "changes_requested", "approved"];
const LIVE = [...OPEN, "accepted"];

export interface HandFamily {
  key: string;
  designs: RunDesign[];
  title: string;
  /** Every design of it is locked: it can be handed on. */
  ready: boolean;
  handed: Handed | undefined;
  link: WorkspaceLinkRecord | undefined;
  lockedAt: string;
}

/** The request that says where one locked design of a run stands; null when none carries it. */
export function requestForDesign(runId: string, lockedHash: string | null, links: readonly WorkspaceLinkRecord[]) {
  const carries = (link: WorkspaceLinkRecord) => {
    const members = handedMembers(link);
    // a request that does not name its designs speaks for the whole run
    return members.length === 0 || members.some((m) => m.lock_hash === lockedHash);
  };
  return standingLink(links.filter((l) => l.source?.run_id === runId && carries(l))) ?? null;
}

/** The request that says where what was handed on stands; null when none carries it. */
export function requestOf(handed: Pick<Handed, "objectId" | "version">, links: readonly WorkspaceLinkRecord[]) {
  return (
    standingLink(
      links.filter((l) => l.items?.some((i) => i.object_id === handed.objectId && i.version === handed.version)),
    ) ?? null
  );
}

/** The families of a run, the one locked first at the top; only those with a locked design. */
export function handFamilies(
  designs: readonly RunDesign[],
  handed: readonly Handed[],
  links: readonly WorkspaceLinkRecord[],
): HandFamily[] {
  const groups = new Map<string, RunDesign[]>();
  for (const design of designs) {
    if (design.status === "superseded") continue;
    groups.set(design.familyKey, [...(groups.get(design.familyKey) ?? []), design]);
  }
  return [...groups]
    .filter(([, members]) => members.some((d) => d.status === "committed"))
    .map(([key, members]) => {
      const ready = members.every((d) => d.status === "committed" && !d.incomplete);
      // a design handed on alone may be read later as one of its question's family
      const record =
        handed.find((h) => h.familyKey === key) ??
        handed.find((h) => members.every((d) => h.members.some((m) => m.designId === d.id)));
      // a plan changed and locked again after the hand-on is handed on again
      const current =
        record && members.every((d) => record.members.some((m) => m.designId === d.id && m.version === d.version))
          ? record
          : undefined;
      const link = current ? (requestOf(current, links) ?? undefined) : undefined;
      const lockedAt =
        members
          .map((d) => d.lockedAt ?? "")
          .filter(Boolean)
          .sort()[0] ?? "";
      return { key, designs: members, title: members[0].title, ready, handed: current, link, lockedAt };
    })
    .sort((a, b) => a.lockedAt.localeCompare(b.lockedAt));
}

/** An open request from this run to Execution: the backend takes one at a time. */
export const openRequest = (links: readonly WorkspaceLinkRecord[]) => links.find((l) => OPEN.includes(l.status));

export const isRequested = (family: HandFamily) => Boolean(family.link && LIVE.includes(family.link.status));

export interface HandOnPlan {
  handOn: HandFamily[];
  finish: boolean;
  /** The families to send to Execution, the one locked first at the top; empty while a request is open. */
  requests: HandFamily[];
}

/**
 * What is left to do for the chosen families, in order: hand each on (a finished run no longer can),
 * finish the run, then send each to Execution. The lock was the approval, so a request is taken at once; one
 * that still waits for a Project Manager holds the next ones back.
 */
export function handOnPlan({
  families,
  chosen,
  runOpen,
  links,
}: {
  families: readonly HandFamily[];
  chosen: readonly string[];
  runOpen: boolean;
  links: readonly WorkspaceLinkRecord[];
}): HandOnPlan {
  const picked = families.filter((f) => chosen.includes(f.key) && (f.handed || (runOpen && f.ready)));
  return {
    handOn: picked.filter((f) => !f.handed),
    finish: runOpen && picked.length > 0,
    requests: openRequest(links) ? [] : picked.filter((f) => !isRequested(f)),
  };
}
