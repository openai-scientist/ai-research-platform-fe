import type {
  RelationDiagramModel,
  RelationDiagramNode,
  RelationLookupBranch,
} from "@/lib/api/services/dataset-package-schemas";

/** One table card of the compact relationship diagram. */
export interface ErdTable {
  node: RelationDiagramNode;
  main: boolean;
  /** The key columns shown on the card, in order: the join to its parent first, then the joins to its children. */
  keys: string[];
  /** Files stacked under the main table (more rows). */
  stacked: RelationDiagramNode[];
  /** Share of rows that found a match, for a joined table (0..1). */
  coverage: number | null;
  cardinality: string | null;
}

/** A join line: from a key row of `parent` to the same key row of `child`. */
export interface ErdEdge {
  parent: string;
  child: string;
  key: string;
  side: "left" | "right";
}

export interface ErdLayout {
  /** Columns left to right; the main table sits in `columns[mainIndex]`. */
  columns: ErdTable[][];
  mainIndex: number;
  edges: ErdEdge[];
}

function pushUnique(list: string[], value: string | null | undefined) {
  if (value && !list.includes(value)) list.push(value);
}

function activeBranches(branches: readonly RelationLookupBranch[]): RelationLookupBranch[] {
  return branches
    .filter((branch) => !branch.suggested)
    .map((branch) => ({ ...branch, children: activeBranches(branch.children) }))
    .sort((a, b) => a.node.name.localeCompare(b.node.name));
}

/**
 * Lay the package out as columns: the main table in the middle, the tables joined to it split
 * between its left and right, and a table joined through another one a column further out on
 * the same side. Reference-only files are not part of the diagram.
 */
export function buildErdLayout(model: RelationDiagramModel): ErdLayout | null {
  const primary = model.primary;
  if (!primary) return null;
  const branches = activeBranches(model.branches);
  const leftCount = Math.floor(branches.length / 2);
  const left = branches.slice(0, leftCount);
  const right = branches.slice(leftCount);

  const mainKeys: string[] = [];
  for (const branch of branches) pushUnique(mainKeys, branch.key);
  const main: ErdTable = {
    node: primary,
    main: true,
    keys: mainKeys,
    stacked: model.stacks.filter((item) => !item.suggested).map((item) => item.node),
    coverage: null,
    cardinality: null,
  };

  const leftColumns: ErdTable[][] = [];
  const rightColumns: ErdTable[][] = [];
  const edges: ErdEdge[] = [];

  const place = (branch: RelationLookupBranch, parent: string, depth: number, side: "left" | "right") => {
    const keys: string[] = [];
    pushUnique(keys, branch.key);
    for (const child of branch.children) pushUnique(keys, child.key);
    const columns = side === "left" ? leftColumns : rightColumns;
    columns[depth] ??= [];
    columns[depth].push({
      node: branch.node,
      main: false,
      keys,
      stacked: [],
      coverage: branch.coverage,
      cardinality: branch.cardinality,
    });
    if (branch.key) edges.push({ parent, child: branch.node.name, key: branch.key, side });
    for (const child of branch.children) place(child, branch.node.name, depth + 1, side);
  };
  for (const branch of left) place(branch, primary.name, 0, "left");
  for (const branch of right) place(branch, primary.name, 0, "right");

  const columns = [...[...leftColumns].reverse(), [main], ...rightColumns];
  return { columns, mainIndex: leftColumns.length, edges };
}
