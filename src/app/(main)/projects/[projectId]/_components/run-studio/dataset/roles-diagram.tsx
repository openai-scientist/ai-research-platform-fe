import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "cn";
import { RotateCcw, SkipForward } from "lucide-react";
import { motion } from "motion/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { type DatasetActivity, record, records, string, strings, words } from "@/lib/run-stream/dataset-model";

import { AgentCursor, PulseDot } from "../run-bits";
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
const REQ_DRAW_MS = 750;
const TARGET_DRAW_MS = 1000;
/** Remember role diagrams already drawn so switching away and back renders them complete instead of redrawing. */
const completedRoleGraphs = new Set<string>();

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
  cursorId,
  fresh = false,
  highlighted = false,
  reducedMotion = false,
}: {
  title: string;
  detail?: string;
  tag?: string;
  tone: string;
  cursorId?: string;
  fresh?: boolean;
  highlighted?: boolean;
  reducedMotion?: boolean;
}) {
  return (
    <motion.div
      data-cursor={cursorId}
      initial={fresh && !reducedMotion ? { opacity: 0, scale: 0.92, y: 10 } : false}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: reducedMotion ? 0 : 0.34, ease: [0.16, 1, 0.3, 1] }}
      className={cn(
        "flex h-[76px] w-full min-w-0 flex-col justify-center gap-1 rounded-lg border px-3 py-2 transition-shadow duration-300",
        tone,
        highlighted && "shadow-md ring-2 ring-sky-500/60",
      )}
    >
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="truncate font-semibold text-sm">{title}</span>
        {tag && <span className="shrink-0 text-[10px] text-muted-foreground">{tag}</span>}
      </div>
      {detail && <span className="line-clamp-2 break-words text-muted-foreground text-xs">{detail}</span>}
    </motion.div>
  );
}

/** Question-map links and explicit exposure/outcome pairs published in the Dataset snapshot. */
export function RolesDiagram({
  artifacts,
  active = false,
  reducedMotion = false,
  follow = true,
}: {
  artifacts: DatasetArtifacts;
  events?: DatasetActivity[];
  active?: boolean;
  reducedMotion?: boolean;
  follow?: boolean;
}) {
  const map = records(artifacts.snapshot.question_map);
  const pairs = records(artifacts.snapshot.pair_fitness);
  const rows = useMemo(
    () =>
      map.map((entry, index) => {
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
      }),
    [map],
  );

  const pairCount = useMemo(() => {
    const seen = new Set<string>();
    for (const pair of pairs) {
      const exposure = string(pair.exposure);
      const outcome = string(pair.outcome);
      if (!exposure || !outcome || exposure === outcome) continue;
      seen.add([exposure, outcome].sort().join("\u0000"));
    }
    return seen.size;
  }, [pairs]);

  const totalSteps = rows.length * 2 + (pairCount > 0 ? 1 : 0);
  const graphSignature = `${rows.map((r) => `${r.kind}:${r.column ?? "gap"}`).join("|")}:${pairCount}`;

  // Step-by-step drawing state: 1..totalSteps while drawing, >= totalSteps when complete.
  const [drawStep, setDrawStep] = useState<number>(() =>
    reducedMotion || !active || completedRoleGraphs.has(graphSignature) ? totalSteps : 1,
  );
  const [replayNonce, setReplayNonce] = useState(0);
  const animatedSignature = useRef<string | null>(completedRoleGraphs.has(graphSignature) ? graphSignature : null);
  const diagramHostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!rows.length) {
      setDrawStep(0);
      return;
    }
    if (reducedMotion || completedRoleGraphs.has(graphSignature)) {
      animatedSignature.current = graphSignature;
      completedRoleGraphs.add(graphSignature);
      setDrawStep(totalSteps);
      return;
    }
    // Start progressive drawing once when a live graph first arrives (or when the user clicks Replay).
    if (animatedSignature.current !== graphSignature) {
      animatedSignature.current = graphSignature;
      setDrawStep(active ? 1 : totalSteps);
      if (!active) completedRoleGraphs.add(graphSignature);
    }
  }, [active, graphSignature, reducedMotion, rows.length, totalSteps]);

  const isDrawing = totalSteps > 0 && drawStep > 0 && drawStep < totalSteps && !reducedMotion;
  const drawStepRef = useRef(drawStep);
  drawStepRef.current = drawStep;

  useEffect(() => {
    if (totalSteps > 0 && drawStep >= totalSteps && graphSignature) {
      completedRoleGraphs.add(graphSignature);
    }
  }, [drawStep, graphSignature, totalSteps]);

  useEffect(() => {
    return () => {
      if (drawStepRef.current > 1 && graphSignature) {
        completedRoleGraphs.add(graphSignature);
      }
    };
  }, [graphSignature]);

  useEffect(() => {
    void replayNonce;
    if (!isDrawing) return;
    const isRequirementBeat = drawStep % 2 === 1 && drawStep <= rows.length * 2;
    const delay = isRequirementBeat ? REQ_DRAW_MS : TARGET_DRAW_MS;
    const timer = window.setTimeout(() => {
      setDrawStep((current) => Math.min(totalSteps, current + 1));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [drawStep, isDrawing, replayNonce, rows.length, totalSteps]);

  const effectiveStep = reducedMotion ? totalSteps : Math.min(drawStep, totalSteps);
  const visibleRowCount = Math.min(rows.length, Math.ceil(effectiveStep / 2));

  // Determine which node is currently being drawn so the Methodologist cursor flies right onto it.
  const activeNodeTarget = useMemo(() => {
    if (!isDrawing || effectiveStep <= 0 || effectiveStep > rows.length * 2) return null;
    const rowIdx = Math.floor((effectiveStep - 1) / 2);
    const row = rows[rowIdx];
    if (!row) return null;
    if (effectiveStep % 2 === 1) return `node:${row.id}`;
    return row.gap ? `node:gap:${row.id}` : `node:field:${row.column}`;
  }, [effectiveStep, isDrawing, rows]);

  const activeCaption = useMemo(() => {
    if (!isDrawing || effectiveStep <= 0) return null;
    if (effectiveStep > rows.length * 2) return "Linking evaluated fitness pairs…";
    const rowIdx = Math.floor((effectiveStep - 1) / 2);
    const row = rows[rowIdx];
    if (!row) return null;
    const stepLabel = `${rowIdx + 1} / ${rows.length}`;
    if (effectiveStep % 2 === 1) {
      return `Mapping ${stepLabel} · ${words(row.kind)}`;
    }
    return `Mapping ${stepLabel} · ${words(row.kind)} → ${row.gap ? "coverage gap" : row.column}`;
  }, [effectiveStep, isDrawing, rows]);

  const [cursorTarget, setCursorTarget] = useState<string | null>(null);
  const cursorVersion = `${graphSignature}:${effectiveStep}:${replayNonce}`;

  useLayoutEffect(() => {
    void cursorVersion;
    if (!activeNodeTarget || reducedMotion) {
      setCursorTarget(null);
      return;
    }
    // Wait a frame so ReactFlow places the newly added node inside the viewport before moving the cursor.
    const raf = window.requestAnimationFrame(() => {
      const host = diagramHostRef.current;
      const targetEl = host?.querySelector<HTMLElement>(`[data-cursor="${CSS.escape(activeNodeTarget)}"]`);
      if (targetEl) {
        setCursorTarget(activeNodeTarget);
        if (follow) {
          targetEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      } else {
        setCursorTarget(null);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeNodeTarget, cursorVersion, follow, reducedMotion]);

  const requirements = new Map(rows.map((row, index) => [row.id, { ...row, y: firstY + index * rowGap }]));
  const fields = new Map<string, { name: string; role: string; note?: string; y: number; firstRowIndex: number }>();
  for (const row of rows) {
    if (row.gap || !row.column || fields.has(row.column)) continue;
    const source = rows.find((entry) => entry.column === row.column);
    fields.set(row.column, {
      name: row.column,
      role: source?.kind ?? "Dataset column",
      note: source?.note,
      y: firstY + row.index * rowGap,
      firstRowIndex: row.index,
    });
  }
  for (const pair of pairs) {
    for (const [column, role] of [
      [string(pair.exposure), "Exposure"],
      [string(pair.outcome), "Outcome"],
    ] as const) {
      if (column && !fields.has(column)) {
        fields.set(column, {
          name: column,
          role,
          y: firstY + (rows.length + fields.size) * rowGap,
          firstRowIndex: rows.length,
        });
      }
    }
  }
  const gaps = new Map<string, { name: string; note?: string; y: number; rowIndex: number }>();
  for (const row of rows) {
    if (row.gap) {
      gaps.set(row.id, {
        name: row.requirement,
        note: row.note,
        y: requirements.get(row.id)?.y ?? firstY,
        rowIndex: row.index,
      });
    }
  }

  const maxX = gaps.size > 0 ? 770 + fieldWidth : 430 + fieldWidth;
  const maxY = firstY + Math.max(0, Math.max(rows.length, fields.size + gaps.size) - 1) * rowGap + nodeHeight;

  // Invisible corner bounds anchors keep ReactFlow's fitView locked steady while nodes draw in one by one.
  const boundAnchors: BoxNode[] = rows.length
    ? [
        {
          id: "bounds:tl",
          type: "box",
          position: { x: 24, y: firstY },
          selectable: false,
          draggable: false,
          focusable: false,
          data: { w: 1, h: 1, content: <span aria-hidden className="pointer-events-none block size-px opacity-0" /> },
        },
        {
          id: "bounds:br",
          type: "box",
          position: { x: maxX, y: maxY },
          selectable: false,
          draggable: false,
          focusable: false,
          data: { w: 1, h: 1, content: <span aria-hidden className="pointer-events-none block size-px opacity-0" /> },
        },
      ]
    : [];

  const allPositions = new Map<string, Box>();
  for (const row of requirements.values()) {
    allPositions.set(row.id, { x: 24, y: row.y, w: requirementWidth, h: nodeHeight });
  }
  for (const [column, field] of fields.entries()) {
    allPositions.set(`field:${column}`, { x: 430, y: field.y, w: fieldWidth, h: nodeHeight });
  }
  for (const [id, gap] of gaps.entries()) {
    allPositions.set(`gap:${id}`, { x: 770, y: gap.y, w: fieldWidth, h: nodeHeight });
  }

  const visibleNodes: BoxNode[] = [
    ...boundAnchors,
    ...[...requirements.values()]
      .filter((row) => row.index < visibleRowCount)
      .map((row) => {
        const beatIndex = row.index * 2 + 1;
        const highlighted = isDrawing && effectiveStep === beatIndex;
        return {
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
                cursorId={`node:${row.id}`}
                fresh={effectiveStep < totalSteps || replayNonce > 0}
                highlighted={highlighted}
                reducedMotion={reducedMotion}
              />
            ),
          },
        };
      }),
    ...[...fields.entries()]
      .filter(([, field]) => effectiveStep >= (field.firstRowIndex + 1) * 2)
      .map(([column, field]) => {
        const beatIndex = (field.firstRowIndex + 1) * 2;
        const highlighted = isDrawing && effectiveStep === beatIndex;
        return {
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
                cursorId={`node:field:${column}`}
                fresh={effectiveStep < totalSteps || replayNonce > 0}
                highlighted={highlighted}
                reducedMotion={reducedMotion}
              />
            ),
          },
        };
      }),
    ...[...gaps.entries()]
      .filter(([, gap]) => effectiveStep >= (gap.rowIndex + 1) * 2)
      .map(([id, gap]) => {
        const beatIndex = (gap.rowIndex + 1) * 2;
        const highlighted = isDrawing && effectiveStep === beatIndex;
        return {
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
                cursorId={`node:gap:${id}`}
                fresh={effectiveStep < totalSteps || replayNonce > 0}
                highlighted={highlighted}
                reducedMotion={reducedMotion}
              />
            ),
          },
        };
      }),
  ];

  const visibleEdges: LinkEdge[] = rows
    .filter((row) => effectiveStep >= (row.index + 1) * 2)
    .map((row) => {
      const source = allPositions.get(row.id) as Box;
      const targetId = row.gap ? `gap:${row.id}` : `field:${row.column}`;
      const target = allPositions.get(targetId) as Box;
      const justDrawn = !reducedMotion && effectiveStep === (row.index + 1) * 2;
      return {
        id: `edge:${row.id}`,
        source: row.id,
        target: targetId,
        type: "link",
        ...sides(source, target),
        data: {
          label: row.gap ? "coverage gap" : row.coverage ? words(row.coverage) : "mapped",
          stroke: row.gap ? "stroke-amber-600" : justDrawn ? "stroke-sky-600" : "stroke-foreground/35",
          fill: row.gap ? "fill-amber-600" : justDrawn ? "fill-sky-600" : "fill-foreground/35",
          dash: row.gap ? "4 4" : undefined,
          fresh: justDrawn || replayNonce > 0,
        },
      };
    });

  if (effectiveStep >= totalSteps) {
    const paired = new Set<string>();
    for (const pair of pairs) {
      const exposure = string(pair.exposure);
      const outcome = string(pair.outcome);
      if (!exposure || !outcome || exposure === outcome) continue;
      const id = [exposure, outcome].sort().join("\u0000");
      if (paired.has(id)) continue;
      paired.add(id);
      const source = allPositions.get(`field:${exposure}`);
      const target = allPositions.get(`field:${outcome}`);
      if (!source || !target) continue;
      visibleEdges.push({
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
          fresh: !reducedMotion && replayNonce > 0,
        },
      });
    }
  }

  const height = Math.max(320, Math.max(rows.length, fields.size + gaps.size) * rowGap + 48);
  const verdict = record(artifacts.snapshot.fitness_verdict);
  const hasGraph = rows.length > 0;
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
    ...(pairCount > 0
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

  const handleReplay = () => {
    completedRoleGraphs.delete(graphSignature);
    setReplayNonce((n) => n + 1);
    setDrawStep(1);
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {hasGraph ? (
        <section className="min-w-0">
          <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold text-base">Question-to-data map</h3>
              <p className="mt-0.5 max-w-3xl text-muted-foreground text-sm">
                Published question roles connect to the columns used to represent them.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isDrawing && activeCaption && (
                <span className="inline-flex items-center gap-2 rounded-full bg-sky-500/12 px-2.5 py-1 font-medium text-sky-700 text-xs dark:text-sky-300">
                  <PulseDot className="bg-sky-500" />
                  {activeCaption}
                </span>
              )}
              {isDrawing ? (
                <Button type="button" size="xs" variant="outline" onClick={() => setDrawStep(totalSteps)}>
                  <SkipForward data-icon="inline-start" className="size-3" />
                  Show all
                </Button>
              ) : (
                !reducedMotion && (
                  <Button type="button" size="xs" variant="ghost" onClick={handleReplay}>
                    <RotateCcw data-icon="inline-start" className="size-3" />
                    Replay drawing
                  </Button>
                )
              )}
            </div>
          </header>
          <div className="grid min-w-0 items-stretch 2xl:grid-cols-[minmax(0,1fr)_250px]">
            <div ref={diagramHostRef} className="relative min-w-0">
              <AgentCursor
                agent={isDrawing && !reducedMotion ? "methodologist" : null}
                container={diagramHostRef}
                target={cursorTarget}
                version={cursorVersion}
                clickKey={effectiveStep}
              />
              <Diagram
                nodes={visibleNodes}
                edges={visibleEdges}
                nodeTypes={BOX_TYPES}
                fitKey={`dataset-relationships-v4:${graphSignature}`}
                label="Published question roles, dataset columns, and coverage relationships"
                className="min-w-0 rounded-lg bg-muted/20 ring-1 ring-border"
                style={{ height, minHeight: 320 }}
              />
            </div>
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
        <div className="flex justify-end">
          <Dialog>
            <DialogTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                Open role mapping details
              </Button>
            </DialogTrigger>
            <DialogContent className="flex max-h-[85vh] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
              <DialogHeader className="border-b px-4 py-3 pr-12">
                <DialogTitle>Published role mapping</DialogTitle>
                <DialogDescription className="text-xs leading-relaxed">
                  Recorded question requirements, mapped columns, coverage, and notes.
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
                <DataTable
                  labels={["Requirement", "Column", "Coverage", "Notes"]}
                  rows={rows.map((row) => [
                    words(row.kind),
                    row.column ?? "No column mapped",
                    row.coverage ? words(row.coverage) : "No coverage status",
                    row.note ?? "—",
                  ])}
                />
              </div>
            </DialogContent>
          </Dialog>
        </div>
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
