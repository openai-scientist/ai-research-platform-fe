"use client";

import { memo, useMemo } from "react";

import type { QuestionCanvasResponse } from "@/lib/api/services/hsw";
import type {
  CanvasPiece,
  CanvasPieceId,
  EntityType,
  MapEdge,
  MapNode,
  MapRelation,
  RelationStatus,
} from "@/lib/run-stream/contract";
import type { MapContent } from "@/lib/run-stream/run-state";

import { MapScene } from "../../../../_components/run-studio/scenes/map-scene";
import { canvasCopy } from "../plain-copy";

const VALID_ENTITY_TYPES = new Set<EntityType>([
  "evidence",
  "claim",
  "gap",
  "question",
  "hypothesis",
  "assumption",
  "contribution",
]);

const VALID_RELATIONS = new Set<MapRelation>([
  "supports",
  "contradicts",
  "substantiates",
  "motivates",
  "decomposes_into",
  "proposes_answer_to",
  "provides_rationale_for",
  "depends_on",
  "addresses",
  "informs",
  "targets",
]);

const VALID_STATUSES = new Set<RelationStatus>(["stated", "derived", "unreviewed"]);

const VALID_PIECE_IDS = new Set<CanvasPieceId>([
  "puzzle",
  "audience",
  "question",
  "theory",
  "setting",
  "design",
  "findings",
  "contributions",
  "boundaries",
]);

function asStr(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** A text meant to be read, as opposed to an id or a code. */
const asCopy = (value: unknown): string => canvasCopy(asStr(value));

/**
 * Adapts the backend HSW `GET .../question/canvas` payload into the Run Studio `MapContent` shape
 * so we can directly reuse `MapScene` (9-piece AMJ Research Canvas + Layered Discourse Graph + exports).
 *
 * Normalizes node IDs to `${type}:${code}` (e.g. `claim:C1`, `gap:G1`, `question:Q1`, `hypothesis:H1`)
 * and resolves piece item refs to clean codes (`C1`, `G1`, `Q1`, `H1`) so clicking a ref chip in the
 * Research Canvas highlights that exact entity on the Layered canvas.
 */
export function adaptHswCanvasToMapContent(canvas: QuestionCanvasResponse | null | undefined): MapContent {
  const rawNodes = Array.isArray(canvas?.nodes) ? canvas.nodes : [];
  const rawEdges = Array.isArray(canvas?.edges) ? canvas.edges : [];
  const rawPieces = Array.isArray(canvas?.pieces) ? canvas.pieces : [];

  const idToNormalized = new Map<string, string>();
  const idToCode = new Map<string, string>();
  const nodes: MapNode[] = [];

  for (const raw of rawNodes) {
    if (!raw || typeof raw !== "object") continue;
    const rawId = asStr(raw.id);
    const typeCandidate = asStr(raw.type) as EntityType;
    const type: EntityType = VALID_ENTITY_TYPES.has(typeCandidate) ? typeCandidate : "claim";
    const code = asStr(raw.code) || rawId;
    if (!rawId || !code) continue;

    const normalizedId = rawId.includes(":") ? rawId : `${type}:${code}`;
    idToNormalized.set(rawId, normalizedId);
    idToCode.set(rawId, code);

    const text = asCopy(raw.text) || asCopy(raw.label) || code;
    const label = asCopy(raw.label) || text;
    const stage = typeof raw.stage === "number" && Number.isFinite(raw.stage) ? raw.stage : 2;
    const origin = raw.origin === "literature" || raw.origin === "proposed" ? raw.origin : undefined;
    const source = asStr(raw.source) || undefined;
    const detail = asCopy(raw.detail) || undefined;

    const facts = Array.isArray(raw.facts)
      ? raw.facts
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const rec = item as Record<string, unknown>;
            const fLabel = asStr(rec.label);
            const fValue = asCopy(rec.value);
            return fLabel && fValue ? { label: fLabel, value: fValue } : null;
          })
          .filter((item): item is { label: string; value: string } => item !== null)
      : undefined;

    nodes.push({
      id: normalizedId,
      type,
      code,
      label,
      text,
      stage,
      ...(origin ? { origin } : {}),
      ...(source ? { source } : {}),
      ...(detail ? { detail } : {}),
      ...(facts && facts.length > 0 ? { facts } : {}),
    });
  }

  const edges: MapEdge[] = [];
  for (const raw of rawEdges) {
    if (!raw || typeof raw !== "object") continue;
    const fromRaw = asStr(raw.from);
    const toRaw = asStr(raw.to);
    const relationCandidate = asStr(raw.relation) as MapRelation;
    if (!fromRaw || !toRaw || !VALID_RELATIONS.has(relationCandidate)) continue;

    const from = idToNormalized.get(fromRaw) ?? fromRaw;
    const to = idToNormalized.get(toRaw) ?? toRaw;
    const statusCandidate = asStr(raw.status) as RelationStatus;
    const status: RelationStatus = VALID_STATUSES.has(statusCandidate) ? statusCandidate : "stated";
    const polarity = raw.polarity === "supports" || raw.polarity === "challenges" ? raw.polarity : undefined;

    edges.push({
      id: asStr(raw.id) || `${relationCandidate}:${from}:${to}`,
      from,
      to,
      relation: relationCandidate,
      status,
      rationale: asCopy(raw.rationale),
      provenance: asStr(raw.provenance),
      ...(polarity ? { polarity } : {}),
    });
  }

  const pieces: CanvasPiece[] = [];
  for (const raw of rawPieces) {
    if (!raw || typeof raw !== "object") continue;
    const pieceId = asStr(raw.id) as CanvasPieceId;
    if (!VALID_PIECE_IDS.has(pieceId)) continue;

    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items = rawItems
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const rec = entry as Record<string, unknown>;
        const text = asCopy(rec.text);
        // counted when the review ran, so it can be out of date: the ethics list shows where they stand now
        if (!text || text.startsWith("Ethics questions without an answer")) return null;
        const refs = Array.isArray(rec.refs)
          ? Array.from(
              new Set(
                rec.refs
                  .map((r) => (typeof r === "string" ? idToCode.get(r.trim()) : undefined))
                  .filter((r): r is string => Boolean(r)),
              ),
            )
          : undefined;
        return refs && refs.length > 0 ? { text, refs } : { text };
      })
      .filter((entry): entry is { text: string; refs?: string[] } => entry !== null);

    const status = raw.status === "filled" || items.length > 0 ? "filled" : "pending";
    const note = asCopy(raw.note) || undefined;
    pieces.push({ id: pieceId, items, status, ...(note ? { note } : {}) });
  }

  return {
    stage: "map",
    nodes,
    edges,
    pieces,
  };
}

export function countFilledCanvasPieces(canvas: QuestionCanvasResponse | null | undefined): number {
  if (!Array.isArray(canvas?.pieces)) return 0;
  return canvas.pieces.filter((piece) => {
    if (!piece || typeof piece !== "object") return false;
    const rec = piece as Record<string, unknown>;
    return rec.status === "filled" || (Array.isArray(rec.items) && rec.items.length > 0);
  }).length;
}

export const HswResearchCanvasView = memo(function HswResearchCanvasView({
  canvas,
  topic,
  runLabel,
  date,
  live,
}: {
  canvas: QuestionCanvasResponse | null | undefined;
  topic: string;
  runLabel: string;
  date?: string;
  live: boolean;
}) {
  const data = useMemo(() => adaptHswCanvasToMapContent(canvas), [canvas]);

  return <MapScene data={data} topic={topic} runLabel={runLabel} date={date} live={live} defaultTab="canvas" />;
});
