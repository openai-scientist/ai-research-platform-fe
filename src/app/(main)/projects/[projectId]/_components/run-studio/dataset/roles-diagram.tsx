import { record, records, string, strings, words } from "@/lib/run-stream/dataset-model";

import { BOX_TYPES, type Box, type BoxNode, Diagram, type LinkEdge, sides } from "../writing/flow";
import { DataTable, Pane, Signal } from "./scene-ui";
import { fitnessVerdictTone } from "./semantics";
import type { DatasetArtifacts } from "./use-artifacts";

const requirementWidth = 252;
const fieldWidth = 300;
const nodeHeight = 76;
const rowGap = 108;
const firstY = 28;
const gapTone = "border-amber-500/40 bg-amber-500/10";

type LegendEdge = {
  label: string;
  description: string;
  stroke: string;
  fill: string;
  dash?: string;
  arrow: boolean;
};

function EdgeSample({ edge }: { edge: LegendEdge }) {
  return (
    <svg viewBox="0 0 52 14" className="mt-0.5 size-12 shrink-0 overflow-visible" aria-hidden>
      <line
        x1="1"
        y1="7"
        x2="45"
        y2="7"
        className={edge.stroke}
        strokeWidth="1.6"
        strokeDasharray={edge.dash}
        strokeLinecap="round"
      />
      {edge.arrow && <path d="M43 3 L50 7 L43 11 Z" className={edge.fill} />}
    </svg>
  );
}

function RelationshipLegend({ nodes, edges }: { nodes: { label: string; tone: string }[]; edges: LegendEdge[] }) {
  return (
    <aside
      aria-label="Question-to-data map key"
      className="content-start grid min-w-0 gap-x-5 gap-y-4 border-t bg-muted/10 px-3 py-3 md:grid-cols-2 2xl:col-start-2 2xl:row-start-1 2xl:grid-cols-1 2xl:self-start 2xl:border-t-0 2xl:border-l 2xl:px-4 2xl:py-4"
    >
      <h4 className="col-span-full border-b border-border/60 pb-2 font-semibold text-xs">Diagram key</h4>
      {nodes.length > 0 && (
        <section className="min-w-0">
          <h5 className="mb-2 font-medium text-muted-foreground text-[11px] uppercase tracking-wide">Node roles</h5>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-2 2xl:grid-cols-1">
            {nodes.map((node) => (
              <li key={node.label} className="flex min-w-0 items-center gap-2 text-xs">
                <span aria-hidden className={`size-3 shrink-0 rounded-[3px] border ${node.tone}`} />
                <span className="break-words">{node.label}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {edges.length > 0 && (
        <section className="min-w-0">
          <h5 className="mb-2 font-medium text-muted-foreground text-[11px] uppercase tracking-wide">Connections</h5>
          <ul className="flex min-w-0 flex-col gap-2">
            {edges.map((edge) => (
              <li key={edge.label} className="flex min-w-0 items-start gap-2">
                <EdgeSample edge={edge} />
                <p className="min-w-0 break-words text-xs leading-relaxed">
                  <span className="font-medium">{edge.label}</span>
                  <span className="text-muted-foreground"> · {edge.description}</span>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}

function roleTone(kind: string) {
  const value = kind.toLowerCase();
  if (value.includes("exposure")) return "border-sky-500/40 bg-sky-500/10";
  if (value.includes("outcome")) return "border-violet-500/40 bg-violet-500/10";
  if (value.includes("covariate") || value.includes("adjust")) return "border-teal-500/40 bg-teal-500/10";
  if (value.includes("population")) return "border-amber-500/40 bg-amber-500/10";
  return "border-border bg-card";
}

function RelationshipNode({
  title,
  detail,
  tag,
  tone,
}: {
  title: string;
  detail?: string;
  tag?: string;
  tone: string;
}) {
  return (
    <div className={`flex h-[76px] w-full min-w-0 flex-col justify-center gap-1 rounded-lg border px-3 py-2 ${tone}`}>
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate font-semibold text-sm">{title}</span>
        {tag && <span className="shrink-0 text-[10px] text-muted-foreground">{tag}</span>}
      </div>
      {detail && <span className="line-clamp-2 break-words text-muted-foreground text-xs">{detail}</span>}
    </div>
  );
}

/** Question-map links and explicit exposure/outcome pairs published in the Dataset snapshot. */
export function RolesDiagram({ artifacts }: { artifacts: DatasetArtifacts }) {
  const map = records(artifacts.snapshot.question_map);
  const pairs = records(artifacts.snapshot.pair_fitness);
  const rows = map.map((entry, index) => {
    const kind = string(entry.kind ?? entry.role) ?? string(entry.requirement) ?? `Requirement ${index + 1}`;
    const requirement = string(entry.requirement) ?? `${words(kind)} requirement`;
    const column = string(entry.column);
    const coverage = string(entry.coverage);
    const gap = coverage?.toLowerCase() === "gap" || !column;
    return {
      id: `map:${index}`,
      index,
      kind,
      requirement,
      column,
      coverage,
      note: string(entry.note),
      gap,
    };
  });
  const requirements = new Map(rows.map((row, index) => [row.id, { ...row, y: firstY + index * rowGap }]));
  const fields = new Map<string, { name: string; role: string; note?: string; y: number; gap?: boolean }>();
  for (const row of rows) {
    if (row.gap || !row.column || fields.has(row.column)) continue;
    const source = rows.find((entry) => entry.column === row.column);
    fields.set(row.column, {
      name: row.column,
      role: source?.kind ?? "Dataset column",
      note: source?.note,
      y: firstY + row.index * rowGap,
    });
  }
  for (const pair of pairs) {
    for (const [column, role] of [
      [string(pair.exposure), "Exposure"],
      [string(pair.outcome), "Outcome"],
    ] as const) {
      if (column && !fields.has(column)) {
        fields.set(column, { name: column, role, y: firstY + (rows.length + fields.size) * rowGap });
      }
    }
  }
  const gaps = new Map<string, { name: string; note?: string; y: number }>();
  for (const row of rows) {
    if (row.gap) {
      gaps.set(row.id, { name: row.requirement, note: row.note, y: requirements.get(row.id)?.y ?? firstY });
    }
  }

  const nodes: BoxNode[] = [
    ...[...requirements.values()].map((row) => ({
      id: row.id,
      type: "box" as const,
      position: { x: 24, y: row.y },
      data: {
        w: requirementWidth,
        h: nodeHeight,
        content: (
          <RelationshipNode
            title={words(row.kind)}
            detail={[row.requirement, row.note].filter(Boolean).join(" · ")}
            tag="Requirement"
            tone={roleTone(row.kind)}
          />
        ),
      },
    })),
    ...[...fields.entries()].map(([column, field]) => ({
      id: `field:${column}`,
      type: "box" as const,
      position: { x: 430, y: field.y },
      data: {
        w: fieldWidth,
        h: nodeHeight,
        content: (
          <RelationshipNode
            title={field.name}
            detail={field.note ?? `Dataset column · ${words(field.role)}`}
            tag={words(field.role)}
            tone={roleTone(field.role)}
          />
        ),
      },
    })),
    ...[...gaps.entries()].map(([id, gap]) => ({
      id: `gap:${id}`,
      type: "box" as const,
      position: { x: 770, y: gap.y },
      data: {
        w: fieldWidth,
        h: nodeHeight,
        content: (
          <RelationshipNode
            title="No mapped column"
            detail={gap.note ?? `${gap.name} is not defined in the published question map.`}
            tag="Coverage gap"
            tone={gapTone}
          />
        ),
      },
    })),
  ];
  const position = new Map<string, Box>();
  for (const node of nodes) {
    const width = node.data.w;
    position.set(node.id, { x: node.position.x, y: node.position.y, w: width, h: nodeHeight });
  }
  const edges: LinkEdge[] = rows.map((row) => {
    const source = position.get(row.id) as Box;
    const targetId = row.gap ? `gap:${row.id}` : `field:${row.column}`;
    const target = position.get(targetId) as Box;
    return {
      id: `edge:${row.id}`,
      source: row.id,
      target: targetId,
      type: "link",
      ...sides(source, target),
      data: {
        label: row.gap ? "coverage gap" : row.coverage ? words(row.coverage) : "mapped",
        stroke: row.gap ? "stroke-amber-600" : "stroke-foreground/35",
        fill: row.gap ? "fill-amber-600" : "fill-foreground/35",
        dash: row.gap ? "4 4" : undefined,
      },
    };
  });
  const paired = new Set<string>();
  for (const pair of pairs) {
    const exposure = string(pair.exposure);
    const outcome = string(pair.outcome);
    if (!exposure || !outcome || exposure === outcome) continue;
    const id = [exposure, outcome].sort().join("\u0000");
    if (paired.has(id)) continue;
    paired.add(id);
    const source = position.get(`field:${exposure}`);
    const target = position.get(`field:${outcome}`);
    if (!source || !target) continue;
    edges.push({
      id: `pair:${id}`,
      source: `field:${exposure}`,
      target: `field:${outcome}`,
      type: "link",
      ...sides(source, target),
      data: {
        label: "fitness pair · no causal claim",
        stroke: "stroke-sky-700",
        fill: "fill-sky-700",
        plain: true,
        dash: "6 4",
      },
    });
  }
  const height = Math.max(320, Math.max(rows.length, fields.size + gaps.size) * rowGap + 48);
  const verdict = record(artifacts.snapshot.fitness_verdict);
  const hasGraph = edges.length > 0;
  const gapsCount = rows.filter((row) => row.gap).length;
  const roleTypes = [
    { key: "population", label: "Population", tone: roleTone("population") },
    { key: "exposure", label: "Exposure", tone: roleTone("exposure") },
    { key: "outcome", label: "Outcome", tone: roleTone("outcome") },
    { key: "covariate", label: "Covariate", tone: roleTone("covariate") },
  ].filter(({ key }) =>
    [...rows.map((row) => row.kind), ...[...fields.values()].map((field) => field.role)].some((role) =>
      role.toLowerCase().includes(key),
    ),
  );
  const nodeLegend = [
    ...roleTypes.map(({ label, tone }) => ({ label, tone })),
    ...(gapsCount > 0 ? [{ label: "Coverage gap", tone: gapTone }] : []),
  ];
  const hasEdgeType = (kind: string) => rows.some((row) => !row.gap && row.coverage?.toLowerCase() === kind);
  const edgeLegend: LegendEdge[] = [
    ...(rows.some((row) => !row.gap && !["exact", "derived"].includes(row.coverage?.toLowerCase() ?? ""))
      ? [
          {
            label: "Mapped",
            description: "Question role linked to a column; match type unspecified.",
            stroke: "stroke-foreground/35",
            fill: "fill-foreground/35",
            arrow: true,
          },
        ]
      : []),
    ...(hasEdgeType("exact")
      ? [
          {
            label: "Exact",
            description: "Direct role-to-column match.",
            stroke: "stroke-foreground/35",
            fill: "fill-foreground/35",
            arrow: true,
          },
        ]
      : []),
    ...(hasEdgeType("derived")
      ? [
          {
            label: "Derived",
            description: "Role mapping is derived from published evidence.",
            stroke: "stroke-foreground/35",
            fill: "fill-foreground/35",
            arrow: true,
          },
        ]
      : []),
    ...(gapsCount > 0
      ? [
          {
            label: "Coverage gap",
            description: "No matching column is recorded.",
            stroke: "stroke-amber-600",
            fill: "fill-amber-600",
            dash: "4 4",
            arrow: true,
          },
        ]
      : []),
    ...(edges.some((edge) => edge.id.startsWith("pair:"))
      ? [
          {
            label: "Fitness pair",
            description: "Evaluated association; no causal claim.",
            stroke: "stroke-sky-700",
            fill: "fill-sky-700",
            dash: "6 4",
            arrow: false,
          },
        ]
      : []),
  ];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {hasGraph ? (
        <section className="min-w-0 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
          <header className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold text-base">Question-to-data map</h3>
              <p className="mt-1 max-w-3xl text-muted-foreground text-sm">
                Published question roles connect to the columns used to represent them.
              </p>
            </div>
          </header>
          <div className="grid min-w-0 items-stretch 2xl:grid-cols-[minmax(0,1fr)_250px]">
            <Diagram
              nodes={nodes}
              edges={edges}
              nodeTypes={BOX_TYPES}
              fitKey={`dataset-relationships-v3:${rows.length}:${fields.size}:${gaps.size}:${edges.length}`}
              label="Published question roles, dataset columns, and coverage relationships"
              className="min-w-0 rounded-lg bg-muted/20 ring-1 ring-border"
              style={{ height, minHeight: 320 }}
            />
            <RelationshipLegend nodes={nodeLegend} edges={edgeLegend} />
          </div>
        </section>
      ) : (
        <Pane title="Question-to-data map" description="No relationship edges have been published for this run yet.">
          <p className="text-muted-foreground text-sm">
            The diagram will appear when the Dataset snapshot includes mapped question roles and columns.
          </p>
        </Pane>
      )}
      {(rows.length > 0 || pairs.length > 0) && (
        <Pane title="Published role mapping">
          <DataTable
            labels={["Requirement", "Column", "Coverage", "Notes"]}
            rows={rows.map((row) => [
              words(row.kind),
              row.column ?? "No column mapped",
              row.coverage ? words(row.coverage) : "No coverage status",
              row.note ?? "—",
            ])}
          />
        </Pane>
      )}
      {string(verdict.verdict) && (
        <section className="flex flex-wrap items-start gap-3 border-t pt-4">
          <Signal tone={fitnessVerdictTone(verdict.verdict)}>
            Dataset fitness · {words(string(verdict.verdict) ?? "")}
          </Signal>
          <ul className="flex min-w-0 flex-1 list-disc flex-col gap-1 pl-4 text-sm">
            {strings(verdict.reasons).map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
