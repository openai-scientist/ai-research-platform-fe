import { layout as dagreLayout, Graph } from "@dagrejs/dagre";
import type { Edge, Node } from "@xyflow/react";

import {
  formatCompactRelationEdgeLabel,
  type PackageResourceRole,
  type RelationDiagramModel,
  type RelationDiagramNode,
  type RelationLookupBranch,
  type RelationStackItem,
} from "@/lib/api/services/dataset-package-schemas";

export const RELATION_NODE_WIDTH = 224;
/** Maximum pill width on the desktop React Flow canvas; long join keys truncate cleanly inside this bound. */
export const MAX_EDGE_LABEL_WIDTH = 236;
const STACK_GROUP_PAD_X = 14;
const STACK_GROUP_HEADER_H = 34;
const STACK_GROUP_PAD_BOTTOM = 14;
const STACK_GAP_Y = 24;
const MIN_DAGRE_RANKSEP = 224;
const MAX_DAGRE_RANKSEP = 328;
/** Minimum horizontal clearance reserved on both sides of the edge pill so connector line and arrowhead stay visible. */
const EDGE_LEAD_CLEARANCE = 92;
const DAGRE_NODESEP = 56;
const MIN_CANVAS_HEIGHT = 260;
const MAX_CANVAS_HEIGHT = 520;
const MINIMAP_NODE_THRESHOLD = 6;

/** Estimates rendered single-line pixel width for a compact canvas edge label (`KeyRound` + monospace text + padding). */
export function estimateEdgeLabelWidth(compactLabel: string): number {
  const trimmed = compactLabel.trim();
  if (!trimmed) return 96;
  const estimated = Math.round(36 + trimmed.length * 6.8);
  return Math.max(96, Math.min(MAX_EDGE_LABEL_WIDTH, estimated));
}

/** Computes horizontal separation between connected table columns so edge labels never overlap node borders. */
export function computeRanksepForLabels(compactLabels: readonly string[]): number {
  if (compactLabels.length === 0) return MIN_DAGRE_RANKSEP;
  let widest = 0;
  for (const label of compactLabels) {
    const width = estimateEdgeLabelWidth(label);
    if (width > widest) widest = width;
  }
  return Math.max(MIN_DAGRE_RANKSEP, Math.min(MAX_DAGRE_RANKSEP, widest + EDGE_LEAD_CLEARANCE));
}

export interface ResourceFlowNodeData extends Record<string, unknown> {
  node: RelationDiagramNode;
  highlight: boolean;
  suggested: boolean;
  suggestedRole?: PackageResourceRole;
  suggestedKey?: string | null;
  edgeLabel?: string;
  reason: string | null;
  width: number;
  height: number;
}

export interface StackGroupNodeData extends Record<string, unknown> {
  headName: string;
  stackCount: number;
  width: number;
  height: number;
}

export interface RelationFlowEdgeData extends Record<string, unknown> {
  kind: "lookup" | "stack";
  branch?: RelationLookupBranch;
  /** Full edge label (e.g. `"order_id · many → 1 · 100% match"`) for hover tooltip and popover. */
  edgeLabel: string;
  /** Compact edge chip label (e.g. `"order_id · N→1"`) rendered on the React Flow canvas. */
  compactEdgeLabel: string;
  suggested: boolean;
  resourceName: string;
  providerName: string;
  key: string | null;
  reason: string | null;
}

export type ResourceFlowNode = Node<ResourceFlowNodeData, "resource">;
export type StackGroupFlowNode = Node<StackGroupNodeData, "stackGroup">;
export type RelationFlowNode = ResourceFlowNode | StackGroupFlowNode;
export type RelationFlowEdge = Edge<RelationFlowEdgeData, "relation">;

export interface RelationFlowLayout {
  nodes: RelationFlowNode[];
  edges: RelationFlowEdge[];
  canvasHeight: number;
  showMiniMap: boolean;
  fitKey: string;
}

export function resourceNodeId(name: string): string {
  return `node:${name}`;
}

export function stackGroupNodeId(headName: string): string {
  return `stack-group:${headName}`;
}

export function countBranchNodes(branch: RelationLookupBranch): number {
  let count = 1;
  for (const child of branch.children) count += countBranchNodes(child);
  return count;
}

/** Splits top-level lookup branches into balanced left and right groups around the centre Primary card. */
export function splitBranchesAroundCenter(branches: readonly RelationLookupBranch[]): {
  left: RelationLookupBranch[];
  right: RelationLookupBranch[];
} {
  const left: RelationLookupBranch[] = [];
  const right: RelationLookupBranch[] = [];
  let leftWeight = 0;
  let rightWeight = 0;

  for (const branch of branches) {
    const weight = countBranchNodes(branch);
    if (leftWeight <= rightWeight) {
      left.push(branch);
      leftWeight += weight;
    } else {
      right.push(branch);
      rightWeight += weight;
    }
  }
  return { left, right };
}

function estimateNodeHeight(
  node: RelationDiagramNode,
  options?: { suggested?: boolean; reason?: string | null },
): number {
  const nameLines = Math.max(1, Math.ceil(node.name.length / 22));
  const hasStats = node.row_count !== null || node.column_names.length > 0;
  const reasonText = options?.suggested ? (options.reason?.trim() ?? "") : "";
  const reasonLines = reasonText ? Math.max(1, Math.ceil(reasonText.length / 30)) : 0;
  const height = 56 + nameLines * 20 + (hasStats ? 18 : 0) + (reasonLines > 0 ? 6 + reasonLines * 16 : 0);
  return Math.max(92, height);
}

interface BranchEntry {
  branch: RelationLookupBranch;
  providerName: string;
  side: "left" | "right";
  width: number;
  height: number;
  compactEdgeLabel: string;
}

function collectWingBranches(
  branches: readonly RelationLookupBranch[],
  providerName: string,
  side: "left" | "right",
  out: BranchEntry[],
): void {
  for (const branch of branches) {
    out.push({
      branch,
      providerName,
      side,
      width: RELATION_NODE_WIDTH,
      height: estimateNodeHeight(branch.node, { suggested: branch.suggested, reason: branch.reason }),
      compactEdgeLabel: formatCompactRelationEdgeLabel({
        key: branch.key,
        cardinality: branch.cardinality,
        unique_on_lookup: branch.unique_on_lookup,
      }),
    });
    collectWingBranches(branch.children, branch.node.name, side, out);
  }
}

interface BoxPosition {
  x: number;
  y: number;
  width: number;
  height: number;
}

const PRIMARY_ANCHOR_ID = "__primary_anchor__";

/**
 * Runs Dagre on one wing (left: `LR`, right: `RL`) with edges directed from each lookup
 * to the table that provides its join key so the Primary anchor sits at the inner edge.
 */
function layoutWing(
  anchorWidth: number,
  anchorHeight: number,
  entries: readonly BranchEntry[],
  primaryName: string,
  rankdir: "LR" | "RL",
): Map<string, BoxPosition> {
  const ranksep = computeRanksepForLabels(entries.map((entry) => entry.compactEdgeLabel));
  const graph = new Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir,
    ranksep,
    nodesep: DAGRE_NODESEP,
    marginx: 0,
    marginy: 0,
  });

  graph.setNode(PRIMARY_ANCHOR_ID, { width: anchorWidth, height: anchorHeight });
  const entryIds = new Set<string>();
  for (const entry of entries) {
    const id = resourceNodeId(entry.branch.node.name);
    entryIds.add(id);
    graph.setNode(id, { width: entry.width, height: entry.height });
  }
  for (const entry of entries) {
    const sourceId = resourceNodeId(entry.branch.node.name);
    const targetId =
      entry.providerName === primaryName || !entryIds.has(resourceNodeId(entry.providerName))
        ? PRIMARY_ANCHOR_ID
        : resourceNodeId(entry.providerName);
    graph.setEdge(sourceId, targetId);
  }

  dagreLayout(graph);

  const positions = new Map<string, BoxPosition>();
  for (const nodeId of graph.nodes()) {
    const laidOut = graph.node(nodeId);
    if (!laidOut) continue;
    positions.set(nodeId, {
      x: laidOut.x - laidOut.width / 2,
      y: laidOut.y - laidOut.height / 2,
      width: laidOut.width,
      height: laidOut.height,
    });
  }
  return positions;
}

/**
 * Converts `RelationDiagramModel` into positioned React Flow nodes and edges using Dagre:
 * - Primary (and any stacked members inside a group node) sits in the middle
 * - Lookup branches fan out symmetrically to left and right, with chains extending outward
 * - Edges run from each lookup to the table providing its join key
 * - Check-level suggestions are flagged as dashed animated edges with an Apply control on the label
 */
export function buildRelationFlowLayout(model: RelationDiagramModel): RelationFlowLayout {
  if (!model.primary) {
    return {
      nodes: [],
      edges: [],
      canvasHeight: MIN_CANVAS_HEIGHT,
      showMiniMap: false,
      fitKey: "empty",
    };
  }

  const primary = model.primary;
  const primaryId = resourceNodeId(primary.name);
  const primaryHeight = estimateNodeHeight(primary);
  const hasStacks = model.stacks.length > 0;

  const stackHeights = model.stacks.map((stack) =>
    estimateNodeHeight(stack.node, { suggested: stack.suggested, reason: stack.reason }),
  );
  const groupWidth = hasStacks ? RELATION_NODE_WIDTH + STACK_GROUP_PAD_X * 2 : RELATION_NODE_WIDTH;
  const groupHeight = hasStacks
    ? STACK_GROUP_HEADER_H +
      primaryHeight +
      stackHeights.reduce((sum, h) => sum + STACK_GAP_Y + h, 0) +
      STACK_GROUP_PAD_BOTTOM
    : primaryHeight;

  // Balance lookup branches around the centre primary (single branch sits on the right).
  let leftBranches: RelationLookupBranch[] = [];
  let rightBranches: RelationLookupBranch[] = [];
  if (model.branches.length >= 2) {
    const split = splitBranchesAroundCenter(model.branches);
    leftBranches = split.left;
    rightBranches = split.right;
  } else if (model.branches.length === 1) {
    rightBranches = [...model.branches];
  }

  const leftEntries: BranchEntry[] = [];
  const rightEntries: BranchEntry[] = [];
  collectWingBranches(leftBranches, primary.name, "left", leftEntries);
  collectWingBranches(rightBranches, primary.name, "right", rightEntries);

  const worldPositions = new Map<string, BoxPosition>();

  if (leftEntries.length > 0 && rightEntries.length > 0) {
    const leftPos = layoutWing(groupWidth, groupHeight, leftEntries, primary.name, "LR");
    const rightPos = layoutWing(groupWidth, groupHeight, rightEntries, primary.name, "RL");
    const leftAnchor = leftPos.get(PRIMARY_ANCHOR_ID) ?? { x: 0, y: 0, width: groupWidth, height: groupHeight };
    const rightAnchor = rightPos.get(PRIMARY_ANCHOR_ID) ?? { x: 0, y: 0, width: groupWidth, height: groupHeight };
    const offsetX = leftAnchor.x - rightAnchor.x;
    const offsetY = leftAnchor.y - rightAnchor.y;

    for (const [id, box] of leftPos) {
      worldPositions.set(id, box);
    }
    for (const [id, box] of rightPos) {
      if (id === PRIMARY_ANCHOR_ID) continue;
      worldPositions.set(id, { ...box, x: box.x + offsetX, y: box.y + offsetY });
    }
  } else if (leftEntries.length > 0) {
    const leftPos = layoutWing(groupWidth, groupHeight, leftEntries, primary.name, "LR");
    for (const [id, box] of leftPos) worldPositions.set(id, box);
  } else if (rightEntries.length > 0) {
    const rightPos = layoutWing(groupWidth, groupHeight, rightEntries, primary.name, "RL");
    for (const [id, box] of rightPos) worldPositions.set(id, box);
  } else {
    worldPositions.set(PRIMARY_ANCHOR_ID, { x: 0, y: 0, width: groupWidth, height: groupHeight });
  }

  // Normalize coordinates so top-left starts at (0, 0).
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const box of worldPositions.values()) {
    if (box.x < minX) minX = box.x;
    if (box.y < minY) minY = box.y;
    if (box.y + box.height > maxY) maxY = box.y + box.height;
  }
  if (!Number.isFinite(minX)) minX = 0;
  if (!Number.isFinite(minY)) minY = 0;
  if (!Number.isFinite(maxY)) maxY = groupHeight;

  const shiftX = (x: number) => Math.round(x - minX);
  const shiftY = (y: number) => Math.round(y - minY);

  const nodes: RelationFlowNode[] = [];
  const edges: RelationFlowEdge[] = [];
  const anchorBox = worldPositions.get(PRIMARY_ANCHOR_ID) ?? { x: 0, y: 0, width: groupWidth, height: groupHeight };

  if (hasStacks) {
    const groupId = stackGroupNodeId(primary.name);
    // Parent group node MUST precede its child nodes in React Flow.
    nodes.push({
      id: groupId,
      type: "stackGroup",
      position: { x: shiftX(anchorBox.x), y: shiftY(anchorBox.y) },
      width: groupWidth,
      height: groupHeight,
      style: { width: groupWidth, height: groupHeight },
      selectable: false,
      focusable: false,
      draggable: false,
      data: {
        headName: primary.name,
        stackCount: model.stacks.length,
        width: groupWidth,
        height: groupHeight,
      },
    });

    nodes.push({
      id: primaryId,
      type: "resource",
      parentId: groupId,
      extent: "parent",
      position: { x: STACK_GROUP_PAD_X, y: STACK_GROUP_HEADER_H },
      width: RELATION_NODE_WIDTH,
      height: primaryHeight,
      style: { width: RELATION_NODE_WIDTH },
      data: {
        node: primary,
        highlight: true,
        suggested: false,
        reason: null,
        width: RELATION_NODE_WIDTH,
        height: primaryHeight,
      },
    });

    let cursorY = STACK_GROUP_HEADER_H + primaryHeight + STACK_GAP_Y;
    let previousStackId = primaryId;
    model.stacks.forEach((stack: RelationStackItem, index) => {
      const stackId = resourceNodeId(stack.node.name);
      const height = stackHeights[index];
      nodes.push({
        id: stackId,
        type: "resource",
        parentId: groupId,
        extent: "parent",
        position: { x: STACK_GROUP_PAD_X, y: cursorY },
        width: RELATION_NODE_WIDTH,
        height,
        style: { width: RELATION_NODE_WIDTH },
        data: {
          node: stack.node,
          highlight: false,
          suggested: stack.suggested,
          suggestedRole: "stack",
          reason: stack.reason,
          width: RELATION_NODE_WIDTH,
          height,
        },
      });

      edges.push({
        id: `edge:stack:${stack.node.name}->${primary.name}`,
        type: "relation",
        source: stackId,
        target: previousStackId,
        sourceHandle: "ts",
        targetHandle: "bt",
        animated: stack.suggested,
        zIndex: 10,
        data: {
          kind: "stack",
          edgeLabel: stack.suggested ? "Suggested stack" : "Stacked rows",
          compactEdgeLabel: stack.suggested ? "Suggested stack" : "Stacked rows",
          suggested: stack.suggested,
          resourceName: stack.node.name,
          providerName: primary.name,
          key: null,
          reason: stack.reason,
        },
      });

      previousStackId = stackId;
      cursorY += height + STACK_GAP_Y;
    });
  } else {
    nodes.push({
      id: primaryId,
      type: "resource",
      position: { x: shiftX(anchorBox.x), y: shiftY(anchorBox.y) },
      width: RELATION_NODE_WIDTH,
      height: primaryHeight,
      style: { width: RELATION_NODE_WIDTH },
      data: {
        node: primary,
        highlight: true,
        suggested: false,
        reason: null,
        width: RELATION_NODE_WIDTH,
        height: primaryHeight,
      },
    });
  }

  // Emit all lookup nodes and edges (from lookup -> provider table).
  const allEntries = [...leftEntries, ...rightEntries];
  for (const entry of allEntries) {
    const id = resourceNodeId(entry.branch.node.name);
    const box = worldPositions.get(id) ?? { x: 0, y: 0, width: entry.width, height: entry.height };
    nodes.push({
      id,
      type: "resource",
      position: { x: shiftX(box.x), y: shiftY(box.y) },
      width: entry.width,
      height: entry.height,
      style: { width: entry.width },
      data: {
        node: entry.branch.node,
        highlight: false,
        suggested: entry.branch.suggested,
        suggestedRole: "lookup",
        suggestedKey: entry.branch.key,
        edgeLabel: entry.branch.edgeLabel,
        reason: entry.branch.reason,
        width: entry.width,
        height: entry.height,
      },
    });

    const targetId = resourceNodeId(entry.providerName);
    const sourceHandle = entry.side === "left" ? "rs" : "ls";
    const targetHandle = entry.side === "left" ? "lt" : "rt";
    const compactEdgeLabel = entry.compactEdgeLabel;

    edges.push({
      id: `edge:lookup:${entry.branch.node.name}->${entry.providerName}`,
      type: "relation",
      source: id,
      target: targetId,
      sourceHandle,
      targetHandle,
      animated: entry.branch.suggested,
      data: {
        kind: "lookup",
        branch: entry.branch,
        edgeLabel: entry.branch.edgeLabel,
        compactEdgeLabel,
        suggested: entry.branch.suggested,
        resourceName: entry.branch.node.name,
        providerName: entry.providerName,
        key: entry.branch.key,
        reason: entry.branch.reason,
      },
    });
  }

  const totalHeight = Math.round(maxY - minY);
  const desiredHeight = allEntries.length === 0 && !hasStacks ? MIN_CANVAS_HEIGHT : Math.max(460, totalHeight + 120);
  const canvasHeight = Math.max(MIN_CANVAS_HEIGHT, Math.min(MAX_CANVAS_HEIGHT, desiredHeight));
  const tableNodeCount = 1 + model.stacks.length + allEntries.length;
  const showMiniMap = tableNodeCount >= MINIMAP_NODE_THRESHOLD;

  const fitKey = [
    primary.name,
    ...model.stacks.map((s) => `s:${s.node.name}:${s.suggested ? "1" : "0"}`),
    ...allEntries.map(
      (e) => `l:${e.branch.node.name}:${e.providerName}:${e.branch.key ?? ""}:${e.branch.suggested ? "1" : "0"}`,
    ),
  ].join("|");

  return {
    nodes,
    edges,
    canvasHeight,
    showMiniMap,
    fitKey,
  };
}
