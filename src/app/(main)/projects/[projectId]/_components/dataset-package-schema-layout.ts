import {
  type CombineReport,
  cleanResourceStem,
  type PackageResourceRole,
  type RelationDiagramModel,
  type RelationDiagramNode,
  type RelationLookupBranch,
  type RelationStackItem,
} from "@/lib/api/services/dataset-package-schemas";

export type SchemaNodeColor = "sky" | "violet" | "amber" | "emerald" | "rose" | "teal" | "indigo" | "orange" | "cyan";

export type SchemaDiagramOrientation = "horizontal" | "vertical";

export interface SchemaPoint {
  x: number;
  y: number;
}

export interface SchemaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SchemaDiagramNodeLayout {
  id: string;
  name: string;
  displayName: string;
  labelLines: string[];
  role: PackageResourceRole;
  kind: "primary" | "lookup" | "stack";
  color: SchemaNodeColor;
  suggested: boolean;
  suggestedRole?: PackageResourceRole;
  suggestedKey?: string | null;
  edgeLabel?: string;
  reason: string | null;
  node: RelationDiagramNode;
  /** Cylinder centre coordinates in SVG viewBox units. */
  cx: number;
  cy: number;
  cylinderWidth: number;
  cylinderHeight: number;
  cylinderRy: number;
  /** Label anchor coordinates (textAnchor="middle"). */
  labelX: number;
  labelY: number;
  /** Interactive bounding box aligned with cylinder + label for focus ring and click hit target. */
  hitBox: SchemaBox;
}

export interface SchemaDiagramEdgeLayout {
  id: string;
  kind: "lookup" | "stack";
  fromName: string;
  toName: string;
  /** Arrow polyline points ending at the arrowhead tip. */
  points: SchemaPoint[];
  /** Angle in radians at the final arrowhead tip. */
  arrowAngle: number;
  /** Concise join key label (e.g. `order_id`, `a → b`, or `more rows`). */
  label: string;
  /** Detailed description for tooltips / screen readers. */
  detailLabel: string;
  labelX: number;
  labelY: number;
  labelWidth: number;
  labelHeight: number;
  suggested: boolean;
}

export interface SchemaStackGroupLayout {
  box: SchemaBox;
  label: string;
  headName: string;
  count: number;
}

export interface SchemaDiagramRelationSummary {
  kind: "lookup" | "stack" | "reference";
  resourceName: string;
  targetName?: string;
  keyLabel?: string;
  suggested?: boolean;
  text: string;
}

export interface SchemaDiagramLayout {
  orientation: SchemaDiagramOrientation;
  width: number;
  height: number;
  nodes: SchemaDiagramNodeLayout[];
  edges: SchemaDiagramEdgeLayout[];
  stackGroup: SchemaStackGroupLayout | null;
  relations: SchemaDiagramRelationSummary[];
  ariaLabel: string;
}

export interface BuildSchemaDiagramOptions {
  orientation?: SchemaDiagramOrientation;
  /** Include unapplied check-level suggestions as dashed nodes/edges (used in the Edit dialog). */
  includeSuggestions?: boolean;
}

const LOOKUP_COLORS: readonly SchemaNodeColor[] = ["violet", "amber", "rose", "teal", "indigo", "orange", "emerald"];
const STACK_COLORS: readonly SchemaNodeColor[] = ["emerald", "teal", "cyan", "indigo", "amber"];

const PRIMARY_CYL_W = 52;
const PRIMARY_CYL_H = 54;
const PRIMARY_CYL_RY = 9;

const LOOKUP_CYL_W = 44;
const LOOKUP_CYL_H = 46;
const LOOKUP_CYL_RY = 8;

const STACK_CYL_W = 36;
const STACK_CYL_H = 38;
const STACK_CYL_RY = 6.5;

const LABEL_LINE_HEIGHT = 14;
const LABEL_GAP_Y = 14;
const HIT_PAD_X = 10;
const HIT_PAD_TOP = 8;
const HIT_PAD_BOTTOM = 8;

const H_PAD_X = 28;
const H_PAD_Y = 22;
const H_PRIMARY_SLOT_W = 144;
const H_LOOKUP_SLOT_W = 136;
const H_LOOKUP_SLOT_H = 104;
const H_ROW_GAP = 22;
const H_STACK_ITEM_W = 110;
const H_STACK_ITEM_H = 82;
const H_STACK_GAP_X = 12;
const H_STACK_GAP_Y = 10;
const H_STACK_PAD_X = 14;
const H_STACK_PAD_TOP = 14;
const H_STACK_PAD_BOTTOM = 12;
const H_STACK_CONNECTOR_GAP = 42;
const H_STACK_MAX_COLS = 3;

const V_WIDTH = 340;
const V_PAD_Y = 18;
const V_STACK_MAX_COLS = 2;
const V_STACK_ITEM_W = 122;
const V_STACK_ITEM_H = 78;
const V_TRUNK_BASE_X = 22;
const V_TRUNK_INDENT = 18;
const V_LOOKUP_CX = 258;
const V_LOOKUP_ROW_H = 98;
const V_LOOKUP_ROW_GAP = 14;

/**
 * Formats a join key pair for diagram arrows:
 * - Shows a single column name when both sides use the same name (`patient_id`)
 * - Shows `a → b` when the two sides differ (`order_customer_id → customer_id`)
 */
export function formatJoinKeyPair(leftKey: string | null | undefined, rightKey?: string | null | undefined): string {
  const left = leftKey?.trim() ?? "";
  const right = rightKey?.trim() ?? "";

  if (!left && !right) return "key not set";
  if (left && right) {
    return left === right ? left : `${left} → ${right}`;
  }

  const single = left || right;
  const arrowMatch = single.match(/^(.+?)\s*(?:->|→)\s*(.+)$/);
  if (arrowMatch) {
    const a = arrowMatch[1].trim();
    const b = arrowMatch[2].trim();
    if (a && b) return a === b ? a : `${a} → ${b}`;
  }
  return single;
}

/**
 * Returns true when the package dataset page should render the SVG schema diagram
 * (at least one lookup or stacked table combined with the main table).
 */
export function shouldShowPackageSchemaDiagram(
  resources: readonly { role: PackageResourceRole }[],
  combine?: Pick<CombineReport, "status"> | null,
): boolean {
  if (combine?.status === "unconfigured") return false;
  const hasPrimary = resources.some((resource) => resource.role === "primary");
  if (!hasPrimary) return false;
  return resources.some((resource) => resource.role === "lookup" || resource.role === "stack");
}

/** Wraps a table display name into at most 2 concise lines so labels stay centered under cylinders. */
export function wrapTableLabel(name: string, maxCharsPerLine = 17): string[] {
  const clean = name.trim();
  if (!clean) return ["table"];
  if (clean.length <= maxCharsPerLine) return [clean];

  const tokens = clean.split(/([_\-\s]+)/).filter(Boolean);
  let line1 = "";
  let idx = 0;

  while (idx < tokens.length) {
    const next = line1 + tokens[idx];
    if (line1 && next.length > maxCharsPerLine) break;
    line1 = next;
    idx += 1;
    if (line1.length >= maxCharsPerLine) break;
  }

  if (!line1) {
    line1 = clean.slice(0, maxCharsPerLine);
    const rest = clean.slice(maxCharsPerLine);
    return [line1, rest.length > maxCharsPerLine ? `${rest.slice(0, maxCharsPerLine - 1)}…` : rest];
  }

  const remainder = tokens
    .slice(idx)
    .join("")
    .replace(/^[_\-\s]+/, "");
  if (!remainder) {
    if (line1.length <= maxCharsPerLine) return [line1];
    return [
      line1.slice(0, maxCharsPerLine),
      line1.slice(maxCharsPerLine).length > maxCharsPerLine
        ? `${line1.slice(maxCharsPerLine, maxCharsPerLine * 2 - 1)}…`
        : line1.slice(maxCharsPerLine),
    ];
  }

  const trimmedLine1 = line1.replace(/[_\-\s]+$/, "") || line1;
  const line2 = remainder.length > maxCharsPerLine ? `${remainder.slice(0, maxCharsPerLine - 1)}…` : remainder;
  return [trimmedLine1, line2];
}

/** Estimates pill width in SVG units for a monospace key label. */
export function estimateKeyPillWidth(label: string): number {
  const trimmed = label.trim();
  if (!trimmed) return 68;
  return Math.max(64, Math.min(208, Math.round(trimmed.length * 6.8 + 20)));
}

function displayTableName(node: RelationDiagramNode): string {
  return cleanResourceStem(node.filename || node.name);
}

function filterBranches(
  branches: readonly RelationLookupBranch[],
  includeSuggestions: boolean,
): RelationLookupBranch[] {
  const result: RelationLookupBranch[] = [];
  for (const branch of branches) {
    if (!includeSuggestions && branch.suggested) continue;
    result.push({
      ...branch,
      children: filterBranches(branch.children, includeSuggestions),
    });
  }
  return result;
}

function countSubtreeNodes(branch: RelationLookupBranch): number {
  let count = 1;
  for (const child of branch.children) count += countSubtreeNodes(child);
  return count;
}

function splitTopBranches(branches: readonly RelationLookupBranch[]): {
  left: RelationLookupBranch[];
  right: RelationLookupBranch[];
} {
  if (branches.length <= 1) {
    return { left: [], right: [...branches] };
  }
  const left: RelationLookupBranch[] = [];
  const right: RelationLookupBranch[] = [];
  let leftWeight = 0;
  let rightWeight = 0;

  for (const branch of branches) {
    const weight = countSubtreeNodes(branch);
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

function computeBranchSubtreeHeight(branch: RelationLookupBranch): number {
  if (branch.children.length === 0) return H_LOOKUP_SLOT_H;
  const childrenHeight =
    branch.children.reduce((sum, child) => sum + computeBranchSubtreeHeight(child), 0) +
    (branch.children.length - 1) * H_ROW_GAP;
  return Math.max(H_LOOKUP_SLOT_H, childrenHeight);
}

function computeWingHeight(branches: readonly RelationLookupBranch[]): number {
  if (branches.length === 0) return 0;
  return (
    branches.reduce((sum, branch) => sum + computeBranchSubtreeHeight(branch), 0) + (branches.length - 1) * H_ROW_GAP
  );
}

function makeNodeLayout(params: {
  node: RelationDiagramNode;
  kind: "primary" | "lookup" | "stack";
  color: SchemaNodeColor;
  cx: number;
  cy: number;
  suggested?: boolean;
  suggestedRole?: PackageResourceRole;
  suggestedKey?: string | null;
  edgeLabel?: string;
  reason?: string | null;
  maxCharsPerLine?: number;
}): SchemaDiagramNodeLayout {
  const { node, kind, color, cx, cy } = params;
  const displayName = displayTableName(node);
  const labelLines = wrapTableLabel(displayName, params.maxCharsPerLine ?? (kind === "stack" ? 14 : 17));

  let cylinderWidth = LOOKUP_CYL_W;
  let cylinderHeight = LOOKUP_CYL_H;
  let cylinderRy = LOOKUP_CYL_RY;
  if (kind === "primary") {
    cylinderWidth = PRIMARY_CYL_W;
    cylinderHeight = PRIMARY_CYL_H;
    cylinderRy = PRIMARY_CYL_RY;
  } else if (kind === "stack") {
    cylinderWidth = STACK_CYL_W;
    cylinderHeight = STACK_CYL_H;
    cylinderRy = STACK_CYL_RY;
  }

  const labelY = cy + cylinderHeight / 2 + LABEL_GAP_Y;
  const maxLineChars = Math.max(...labelLines.map((line) => line.length));
  const estLabelWidth = Math.max(cylinderWidth + 16, Math.round(maxLineChars * 6.8 + 12));
  const labelBlockBottom = labelY + (labelLines.length - 1) * LABEL_LINE_HEIGHT + 5;
  const captionExtra = kind === "primary" || params.suggested ? 14 : 0;

  const hitWidth = Math.max(cylinderWidth + HIT_PAD_X * 2, estLabelWidth + 8);
  const hitTop = cy - cylinderHeight / 2 - HIT_PAD_TOP;
  const hitBottom = labelBlockBottom + captionExtra + HIT_PAD_BOTTOM;

  return {
    id: `schema-node:${node.name}`,
    name: node.name,
    displayName,
    labelLines,
    role: node.role,
    kind,
    color,
    suggested: Boolean(params.suggested),
    suggestedRole: params.suggestedRole,
    suggestedKey: params.suggestedKey,
    edgeLabel: params.edgeLabel,
    reason: params.reason ?? null,
    node,
    cx,
    cy,
    cylinderWidth,
    cylinderHeight,
    cylinderRy,
    labelX: cx,
    labelY,
    hitBox: {
      x: cx - hitWidth / 2,
      y: hitTop,
      width: hitWidth,
      height: hitBottom - hitTop,
    },
  };
}

function buildRelationSummaries(
  model: RelationDiagramModel,
  branches: readonly RelationLookupBranch[],
  stacks: readonly RelationStackItem[],
): { relations: SchemaDiagramRelationSummary[]; ariaLabel: string } {
  const relations: SchemaDiagramRelationSummary[] = [];
  const primaryName = model.primary ? displayTableName(model.primary) : null;

  function visitBranch(branch: RelationLookupBranch, parentName: string) {
    const keyLabel = formatJoinKeyPair(branch.key);
    const branchDisplay = displayTableName(branch.node);
    const viaDisplay = cleanResourceStem(parentName);
    const prefix = branch.suggested ? "Suggested lookup: " : "";
    relations.push({
      kind: "lookup",
      resourceName: branch.node.name,
      targetName: parentName,
      keyLabel,
      suggested: branch.suggested,
      text: `${prefix}${branchDisplay} joins ${viaDisplay} on ${keyLabel}`,
    });
    for (const child of branch.children) {
      visitBranch(child, branch.node.name);
    }
  }

  if (model.primary) {
    for (const branch of branches) {
      visitBranch(branch, model.primary.name);
    }
    for (const stack of stacks) {
      const stackDisplay = displayTableName(stack.node);
      const prefix = stack.suggested ? "Suggested stack: " : "";
      relations.push({
        kind: "stack",
        resourceName: stack.node.name,
        targetName: model.primary.name,
        suggested: stack.suggested,
        text: `${prefix}${stackDisplay} adds more rows to ${primaryName}`,
      });
    }
  }

  for (const aside of model.asides) {
    const asideDisplay = displayTableName(aside.node);
    relations.push({
      kind: "reference",
      resourceName: aside.node.name,
      text: `${asideDisplay} kept as reference (${aside.reason})`,
    });
  }

  if (!primaryName) {
    return { relations, ariaLabel: "Dataset relationship diagram: no main table selected." };
  }

  const lookupCount = relations.filter((r) => r.kind === "lookup").length;
  const stackCount = relations.filter((r) => r.kind === "stack").length;
  const refCount = relations.filter((r) => r.kind === "reference").length;

  const summaryParts: string[] = [`Main table ${primaryName}`];
  if (lookupCount > 0) {
    summaryParts.push(`${lookupCount} ${lookupCount === 1 ? "lookup table" : "lookup tables"}`);
  }
  if (stackCount > 0) {
    summaryParts.push(`${stackCount} stacked ${stackCount === 1 ? "file" : "files"}`);
  }
  if (refCount > 0) {
    summaryParts.push(`${refCount} reference ${refCount === 1 ? "file" : "files"}`);
  }

  return {
    relations,
    ariaLabel: `Dataset relationship diagram: ${summaryParts.join(", ")}.`,
  };
}

/** Clips a straight arrow segment so its endpoints stop cleanly outside the source and target cylinder bounds. */
function clipStraightArrow(
  from: { cx: number; cy: number; rx: number; ry: number },
  to: { cx: number; cy: number; rx: number; ry: number },
): { start: SchemaPoint; end: SchemaPoint; angle: number } {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;

  // Approximate elliptical clearance around each cylinder.
  const startOffset = Math.hypot(ux * (from.rx + 10), uy * (from.ry + 12));
  const endOffset = Math.hypot(ux * (to.rx + 12), uy * (to.ry + 12));

  const start = {
    x: from.cx + ux * Math.min(startOffset, dist * 0.35),
    y: from.cy + uy * Math.min(startOffset, dist * 0.35),
  };
  const end = {
    x: to.cx - ux * Math.min(endOffset, dist * 0.35),
    y: to.cy - uy * Math.min(endOffset, dist * 0.35),
  };
  return { start, end, angle: Math.atan2(dy, dx) };
}

function buildHorizontalLayout(
  model: RelationDiagramModel,
  branches: readonly RelationLookupBranch[],
  stacks: readonly RelationStackItem[],
  relations: SchemaDiagramRelationSummary[],
  ariaLabel: string,
): SchemaDiagramLayout {
  const primary = model.primary;
  if (!primary) {
    return {
      orientation: "horizontal",
      width: 320,
      height: 120,
      nodes: [],
      edges: [],
      stackGroup: null,
      relations,
      ariaLabel,
    };
  }

  const { left: leftBranches, right: rightBranches } = splitTopBranches(branches);

  // Compute centre column dimensions (primary + optional stack group beneath).
  const stackCols = stacks.length > 0 ? Math.min(H_STACK_MAX_COLS, stacks.length) : 0;
  const stackRows = stacks.length > 0 ? Math.ceil(stacks.length / H_STACK_MAX_COLS) : 0;
  const stackGroupW =
    stacks.length > 0
      ? Math.max(
          H_PRIMARY_SLOT_W,
          H_STACK_PAD_X * 2 + stackCols * H_STACK_ITEM_W + Math.max(0, stackCols - 1) * H_STACK_GAP_X,
        )
      : 0;
  const stackGroupH =
    stacks.length > 0
      ? H_STACK_PAD_TOP + H_STACK_PAD_BOTTOM + stackRows * H_STACK_ITEM_H + Math.max(0, stackRows - 1) * H_STACK_GAP_Y
      : 0;

  const centerColW = Math.max(H_PRIMARY_SLOT_W, stackGroupW);
  const leftWingH = computeWingHeight(leftBranches);
  const rightWingH = computeWingHeight(rightBranches);
  const wingMaxH = Math.max(leftWingH, rightWingH, H_LOOKUP_SLOT_H);

  // Place primary vertically centred against the lookup wings.
  const primaryCenterY = wingMaxH / 2;
  const primaryNodeRaw = makeNodeLayout({
    node: primary,
    kind: "primary",
    color: "sky",
    cx: 0,
    cy: primaryCenterY,
  });

  const nodes: SchemaDiagramNodeLayout[] = [primaryNodeRaw];
  const edges: SchemaDiagramEdgeLayout[] = [];

  // Place stacked files in a group directly under the primary table.
  let stackGroupRaw: SchemaStackGroupLayout | null = null;
  if (stacks.length > 0) {
    const groupTop = primaryNodeRaw.hitBox.y + primaryNodeRaw.hitBox.height + H_STACK_CONNECTOR_GAP;
    const groupLeft = -stackGroupW / 2;
    stackGroupRaw = {
      box: { x: groupLeft, y: groupTop, width: stackGroupW, height: stackGroupH },
      label: "more rows",
      headName: primary.name,
      count: stacks.length,
    };

    const arrowStartY = groupTop - 3;
    const arrowEndY = primaryNodeRaw.hitBox.y + primaryNodeRaw.hitBox.height + 4;
    const pillW = estimateKeyPillWidth("more rows");
    edges.push({
      id: `schema-edge:stack:${primary.name}`,
      kind: "stack",
      fromName: stacks[0].node.name,
      toName: primary.name,
      points: [
        { x: 0, y: arrowStartY },
        { x: 0, y: arrowEndY },
      ],
      arrowAngle: -Math.PI / 2,
      label: "more rows",
      detailLabel: `${stacks.length} stacked ${stacks.length === 1 ? "file adds" : "files add"} more rows to ${primaryNodeRaw.displayName}`,
      labelX: 0,
      labelY: (arrowStartY + arrowEndY) / 2,
      labelWidth: pillW,
      labelHeight: 20,
      suggested: stacks.every((s) => s.suggested),
    });

    stacks.forEach((stack, idx) => {
      const row = Math.floor(idx / H_STACK_MAX_COLS);
      const col = idx % H_STACK_MAX_COLS;
      const itemsInRow = Math.min(H_STACK_MAX_COLS, stacks.length - row * H_STACK_MAX_COLS);
      const rowWidth = itemsInRow * H_STACK_ITEM_W + (itemsInRow - 1) * H_STACK_GAP_X;
      const rowStartX = -rowWidth / 2 + H_STACK_ITEM_W / 2;
      const cx = rowStartX + col * (H_STACK_ITEM_W + H_STACK_GAP_X);
      const cy = groupTop + H_STACK_PAD_TOP + STACK_CYL_H / 2 + 4 + row * (H_STACK_ITEM_H + H_STACK_GAP_Y);

      nodes.push(
        makeNodeLayout({
          node: stack.node,
          kind: "stack",
          color: STACK_COLORS[idx % STACK_COLORS.length],
          cx,
          cy,
          suggested: stack.suggested,
          suggestedRole: "stack",
          reason: stack.reason,
        }),
      );
    });
  }

  // Deterministic lookup colour assignment across both wings.
  let colorCursor = 0;

  // Compute max key label width per depth on each wing so columns align cleanly with generous arrow room.
  function collectDepthLabelWidths(
    list: readonly RelationLookupBranch[],
    depth: number,
    out: Map<number, number>,
  ): void {
    for (const branch of list) {
      const w = estimateKeyPillWidth(formatJoinKeyPair(branch.key));
      out.set(depth, Math.max(out.get(depth) ?? 72, w));
      collectDepthLabelWidths(branch.children, depth + 1, out);
    }
  }

  function layoutWing(wingBranches: readonly RelationLookupBranch[], direction: -1 | 1): void {
    if (wingBranches.length === 0) return;
    const depthLabelWidths = new Map<number, number>();
    collectDepthLabelWidths(wingBranches, 0, depthLabelWidths);

    const depthCenterX = new Map<number, number>();
    let prevHalfW = centerColW / 2;
    let prevX = 0;
    const maxDepth = Math.max(...depthLabelWidths.keys());
    for (let d = 0; d <= maxDepth; d++) {
      const pillW = depthLabelWidths.get(d) ?? 80;
      const step = prevHalfW + H_LOOKUP_SLOT_W / 2 + pillW + 46;
      const x = prevX + direction * step;
      depthCenterX.set(d, x);
      prevX = x;
      prevHalfW = H_LOOKUP_SLOT_W / 2;
    }

    function placeSiblings(
      siblings: readonly RelationLookupBranch[],
      parentNode: SchemaDiagramNodeLayout,
      depth: number,
      bandTop: number,
      bandHeight: number,
    ): void {
      const totalH = computeWingHeight(siblings);
      let cursorY = bandTop + (bandHeight - totalH) / 2;
      const cx = depthCenterX.get(depth) ?? direction * 240;

      for (const branch of siblings) {
        const subH = computeBranchSubtreeHeight(branch);
        const cy = cursorY + subH / 2;
        const keyLabel = formatJoinKeyPair(branch.key);
        const color = LOOKUP_COLORS[colorCursor % LOOKUP_COLORS.length];
        colorCursor += 1;

        const childNode = makeNodeLayout({
          node: branch.node,
          kind: "lookup",
          color,
          cx,
          cy,
          suggested: branch.suggested,
          suggestedRole: "lookup",
          suggestedKey: branch.key,
          edgeLabel: branch.edgeLabel,
          reason: branch.reason,
        });
        nodes.push(childNode);

        const clipped = clipStraightArrow(
          {
            cx: childNode.cx,
            cy: childNode.cy,
            rx: Math.max(childNode.cylinderWidth / 2, 30),
            ry: childNode.cylinderHeight / 2,
          },
          {
            cx: parentNode.cx,
            cy: parentNode.cy,
            rx: Math.max(parentNode.cylinderWidth / 2, 34),
            ry: parentNode.cylinderHeight / 2,
          },
        );
        const pillW = estimateKeyPillWidth(keyLabel);

        edges.push({
          id: `schema-edge:lookup:${branch.node.name}->${parentNode.name}`,
          kind: "lookup",
          fromName: branch.node.name,
          toName: parentNode.name,
          points: [clipped.start, clipped.end],
          arrowAngle: clipped.angle,
          label: keyLabel,
          detailLabel: branch.edgeLabel,
          labelX: (clipped.start.x + clipped.end.x) / 2,
          labelY: (clipped.start.y + clipped.end.y) / 2,
          labelWidth: pillW,
          labelHeight: 22,
          suggested: branch.suggested,
        });

        if (branch.children.length > 0) {
          placeSiblings(branch.children, childNode, depth + 1, cursorY, subH);
        }
        cursorY += subH + H_ROW_GAP;
      }
    }

    placeSiblings(wingBranches, primaryNodeRaw, 0, primaryCenterY - wingMaxH / 2, wingMaxH);
  }

  layoutWing(leftBranches, -1);
  layoutWing(rightBranches, 1);

  // Normalize coordinates into positive viewBox space with balanced margins.
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  const expandBounds = (box: SchemaBox) => {
    if (box.x < minX) minX = box.x;
    if (box.y < minY) minY = box.y;
    if (box.x + box.width > maxX) maxX = box.x + box.width;
    if (box.y + box.height > maxY) maxY = box.y + box.height;
  };

  for (const node of nodes) expandBounds(node.hitBox);
  if (stackGroupRaw) expandBounds(stackGroupRaw.box);
  for (const edge of edges) {
    expandBounds({
      x: edge.labelX - edge.labelWidth / 2,
      y: edge.labelY - edge.labelHeight / 2,
      width: edge.labelWidth,
      height: edge.labelHeight,
    });
  }

  const offsetX = Math.round(H_PAD_X - minX);
  const offsetY = Math.round(H_PAD_Y - minY);

  const shiftedNodes = nodes.map((n) => ({
    ...n,
    cx: Math.round(n.cx + offsetX),
    cy: Math.round(n.cy + offsetY),
    labelX: Math.round(n.labelX + offsetX),
    labelY: Math.round(n.labelY + offsetY),
    hitBox: {
      x: Math.round(n.hitBox.x + offsetX),
      y: Math.round(n.hitBox.y + offsetY),
      width: Math.round(n.hitBox.width),
      height: Math.round(n.hitBox.height),
    },
  }));

  const shiftedEdges = edges.map((e) => ({
    ...e,
    points: e.points.map((pt) => ({ x: Math.round(pt.x + offsetX), y: Math.round(pt.y + offsetY) })),
    labelX: Math.round(e.labelX + offsetX),
    labelY: Math.round(e.labelY + offsetY),
  }));

  const shiftedStackGroup = stackGroupRaw
    ? {
        ...stackGroupRaw,
        box: {
          x: Math.round(stackGroupRaw.box.x + offsetX),
          y: Math.round(stackGroupRaw.box.y + offsetY),
          width: Math.round(stackGroupRaw.box.width),
          height: Math.round(stackGroupRaw.box.height),
        },
      }
    : null;

  const width = Math.max(360, Math.round(maxX - minX + H_PAD_X * 2));
  const height = Math.max(150, Math.round(maxY - minY + H_PAD_Y * 2));

  return {
    orientation: "horizontal",
    width,
    height,
    nodes: shiftedNodes,
    edges: shiftedEdges,
    stackGroup: shiftedStackGroup,
    relations,
    ariaLabel,
  };
}

function buildVerticalLayout(
  model: RelationDiagramModel,
  branches: readonly RelationLookupBranch[],
  stacks: readonly RelationStackItem[],
  relations: SchemaDiagramRelationSummary[],
  ariaLabel: string,
): SchemaDiagramLayout {
  const primary = model.primary;
  if (!primary) {
    return {
      orientation: "vertical",
      width: V_WIDTH,
      height: 120,
      nodes: [],
      edges: [],
      stackGroup: null,
      relations,
      ariaLabel,
    };
  }

  const centerX = V_WIDTH / 2 + 12;
  const primaryCy = V_PAD_Y + PRIMARY_CYL_H / 2 + HIT_PAD_TOP;
  const primaryNode = makeNodeLayout({
    node: primary,
    kind: "primary",
    color: "sky",
    cx: centerX,
    cy: primaryCy,
    maxCharsPerLine: 20,
  });

  const nodes: SchemaDiagramNodeLayout[] = [primaryNode];
  const edges: SchemaDiagramEdgeLayout[] = [];
  let cursorY = primaryNode.hitBox.y + primaryNode.hitBox.height;

  // Stack group sits directly beneath primary on the phone view too.
  let stackGroup: SchemaStackGroupLayout | null = null;
  if (stacks.length > 0) {
    const groupTop = cursorY + 38;
    const cols = Math.min(V_STACK_MAX_COLS, stacks.length);
    const rows = Math.ceil(stacks.length / V_STACK_MAX_COLS);
    const groupW = Math.min(
      V_WIDTH - 56,
      Math.max(176, H_STACK_PAD_X * 2 + cols * V_STACK_ITEM_W + Math.max(0, cols - 1) * 10),
    );
    const groupH = H_STACK_PAD_TOP + H_STACK_PAD_BOTTOM + rows * V_STACK_ITEM_H + Math.max(0, rows - 1) * 8;
    const groupLeft = Math.round(Math.max(42, centerX - groupW / 2));

    stackGroup = {
      box: { x: groupLeft, y: Math.round(groupTop), width: Math.round(groupW), height: Math.round(groupH) },
      label: "more rows",
      headName: primary.name,
      count: stacks.length,
    };

    const arrowStartY = Math.round(groupTop - 3);
    const arrowEndY = Math.round(primaryNode.hitBox.y + primaryNode.hitBox.height + 4);
    const arrowX = Math.round(groupLeft + groupW / 2);
    edges.push({
      id: `schema-edge:stack:${primary.name}`,
      kind: "stack",
      fromName: stacks[0].node.name,
      toName: primary.name,
      points: [
        { x: arrowX, y: arrowStartY },
        { x: arrowX, y: arrowEndY },
      ],
      arrowAngle: -Math.PI / 2,
      label: "more rows",
      detailLabel: `${stacks.length} stacked ${stacks.length === 1 ? "file adds" : "files add"} more rows to ${primaryNode.displayName}`,
      labelX: arrowX,
      labelY: Math.round((arrowStartY + arrowEndY) / 2),
      labelWidth: estimateKeyPillWidth("more rows"),
      labelHeight: 20,
      suggested: stacks.every((s) => s.suggested),
    });

    stacks.forEach((stack, idx) => {
      const row = Math.floor(idx / V_STACK_MAX_COLS);
      const col = idx % V_STACK_MAX_COLS;
      const itemsInRow = Math.min(V_STACK_MAX_COLS, stacks.length - row * V_STACK_MAX_COLS);
      const slotW = (groupW - H_STACK_PAD_X * 2) / itemsInRow;
      const cx = Math.round(groupLeft + H_STACK_PAD_X + slotW * (col + 0.5));
      const cy = Math.round(groupTop + H_STACK_PAD_TOP + STACK_CYL_H / 2 + 4 + row * (V_STACK_ITEM_H + 8));

      nodes.push(
        makeNodeLayout({
          node: stack.node,
          kind: "stack",
          color: STACK_COLORS[idx % STACK_COLORS.length],
          cx,
          cy,
          suggested: stack.suggested,
          suggestedRole: "stack",
          reason: stack.reason,
          maxCharsPerLine: 13,
        }),
      );
    });

    cursorY = groupTop + groupH;
  }

  // Flatten lookups in tree order along a clean left-trunk orthogonal layout so zero lines cross nodes.
  let colorCursor = 0;
  if (branches.length > 0) {
    cursorY += 18;
  }

  function placeVerticalBranches(
    list: readonly RelationLookupBranch[],
    parentAnchor: { x: number; y: number; name: string; entryDirection: "left" | "bottom"; railY?: number },
    depth: number,
  ): void {
    const trunkX = Math.min(V_TRUNK_BASE_X + depth * V_TRUNK_INDENT, 76);

    for (const branch of list) {
      const cy = Math.round(cursorY + LOOKUP_CYL_H / 2 + HIT_PAD_TOP);
      const cx = V_LOOKUP_CX;
      const color = LOOKUP_COLORS[colorCursor % LOOKUP_COLORS.length];
      colorCursor += 1;
      const keyLabel = formatJoinKeyPair(branch.key);

      const childNode = makeNodeLayout({
        node: branch.node,
        kind: "lookup",
        color,
        cx,
        cy,
        suggested: branch.suggested,
        suggestedRole: "lookup",
        suggestedKey: branch.key,
        edgeLabel: branch.edgeLabel,
        reason: branch.reason,
        maxCharsPerLine: 14,
      });
      nodes.push(childNode);

      const startX = Math.round(childNode.cx - childNode.cylinderWidth / 2 - 12);
      const pillMaxW = Math.max(76, startX - trunkX - 18);
      const pillW = Math.min(pillMaxW, estimateKeyPillWidth(keyLabel));
      const labelX = Math.round((trunkX + startX) / 2);

      // Direct lookups enter the primary table from its left; chained lookups enter their parent from below.
      const points: SchemaPoint[] =
        parentAnchor.entryDirection === "bottom"
          ? [
              { x: startX, y: cy },
              { x: trunkX, y: cy },
              { x: trunkX, y: parentAnchor.railY ?? parentAnchor.y + 10 },
              { x: parentAnchor.x, y: parentAnchor.railY ?? parentAnchor.y + 10 },
              { x: parentAnchor.x, y: parentAnchor.y },
            ]
          : [
              { x: startX, y: cy },
              { x: trunkX, y: cy },
              { x: trunkX, y: parentAnchor.y },
              { x: parentAnchor.x, y: parentAnchor.y },
            ];
      const arrowAngle = parentAnchor.entryDirection === "bottom" ? -Math.PI / 2 : 0;

      edges.push({
        id: `schema-edge:lookup:${branch.node.name}->${parentAnchor.name}`,
        kind: "lookup",
        fromName: branch.node.name,
        toName: parentAnchor.name,
        points,
        arrowAngle,
        label: keyLabel,
        detailLabel: branch.edgeLabel,
        labelX,
        labelY: cy,
        labelWidth: pillW,
        labelHeight: 20,
        suggested: branch.suggested,
      });

      const nodeBottom = Math.max(childNode.hitBox.y + childNode.hitBox.height, cursorY + V_LOOKUP_ROW_H);
      if (branch.children.length > 0) {
        const railY = Math.round(nodeBottom + 12);
        cursorY = railY + 14;
        placeVerticalBranches(
          branch.children,
          {
            x: Math.round(childNode.cx),
            y: Math.round(nodeBottom + 2),
            railY,
            name: childNode.name,
            entryDirection: "bottom",
          },
          depth + 1,
        );
      } else {
        cursorY = nodeBottom + V_LOOKUP_ROW_GAP;
      }
    }
  }

  placeVerticalBranches(
    branches,
    {
      x: Math.round(primaryNode.cx - primaryNode.cylinderWidth / 2 - 12),
      y: Math.round(primaryNode.cy),
      name: primaryNode.name,
      entryDirection: "left",
    },
    0,
  );

  const maxBottom = Math.max(
    cursorY,
    ...nodes.map((n) => n.hitBox.y + n.hitBox.height),
    stackGroup ? stackGroup.box.y + stackGroup.box.height : 0,
  );

  return {
    orientation: "vertical",
    width: V_WIDTH,
    height: Math.max(150, Math.round(maxBottom + V_PAD_Y)),
    nodes,
    edges,
    stackGroup,
    relations,
    ariaLabel,
  };
}

/**
 * Computes a deterministic, React-Flow-free SVG schema layout for a Data Package:
 * - Main table in the centre (or top on phone vertical layout)
 * - Lookup tables fanned around it with straight arrows labelled by join key pair
 * - Stacked files grouped under the main table labelled `"more rows"`
 * - Reference-only files excluded from the SVG graph (returned in `relations` and rendered as chips)
 */
export function buildSchemaDiagramLayout(
  model: RelationDiagramModel,
  options?: BuildSchemaDiagramOptions,
): SchemaDiagramLayout {
  const orientation = options?.orientation ?? "horizontal";
  const includeSuggestions = options?.includeSuggestions ?? false;

  const branches = filterBranches(model.branches, includeSuggestions);
  const stacks = includeSuggestions ? model.stacks : model.stacks.filter((item) => !item.suggested);
  const { relations, ariaLabel } = buildRelationSummaries(model, branches, stacks);

  if (orientation === "vertical") {
    return buildVerticalLayout(model, branches, stacks, relations, ariaLabel);
  }
  return buildHorizontalLayout(model, branches, stacks, relations, ariaLabel);
}
