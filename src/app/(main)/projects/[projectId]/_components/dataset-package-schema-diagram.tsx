"use client";

import { type ReactNode, useMemo, useState } from "react";

import { cn } from "cn";
import { AlertTriangle, Check, Crown, FileText, Layers, Link2, Link2Off } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  availableJoinKeysForResource,
  buildRelationDiagramModel,
  type CombineReport,
  cleanResourceStem,
  formatRelationSummary,
  type PackageRelationSuggestion,
  type PackageResourceRole,
  type RelationAsideItem,
  type RelationDiagramNode,
  type RelationDiagramResourceInput,
  type RelationSecondaryStackGroup,
} from "@/lib/api/services/dataset-package-schemas";

import { RESOURCE_ROLE_META, ResourceRoleBadge } from "./dataset-package-badge";
import {
  buildSchemaDiagramLayout,
  type SchemaDiagramEdgeLayout,
  type SchemaDiagramLayout,
  type SchemaDiagramNodeLayout,
  type SchemaNodeColor,
  type SchemaPoint,
} from "./dataset-package-schema-layout";

export interface DatasetPackageSchemaDiagramProps {
  resources: readonly RelationDiagramResourceInput[];
  suggestion?: PackageRelationSuggestion | null;
  combineReport?: CombineReport | null;
  detecting?: boolean;
  customized?: boolean;
  selectedResource?: string;
  onSelectResource?: (name: string) => void;
  /** When true (Edit data package dialog), clicking a table opens the role editor popover. */
  editable?: boolean;
  disabled?: boolean;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
  /** Optional header action (e.g. Add files + Cards/Map/Table toggle in the builder dialog). */
  headerAction?: ReactNode;
  /** Hide the summary/header row (used on the dataset page where the summary sits above). */
  hideSummary?: boolean;
  /** Render on a flush muted band without an outer border box (flat Kaggle Data Card style). */
  borderless?: boolean;
  className?: string;
}

const NODE_COLOR_CLASSES: Record<SchemaNodeColor, { body: string; cap: string; band: string }> = {
  sky: {
    body: "fill-sky-500/20 stroke-sky-600 dark:fill-sky-400/20 dark:stroke-sky-400",
    cap: "fill-sky-500/35 stroke-sky-600 dark:fill-sky-400/35 dark:stroke-sky-400",
    band: "stroke-sky-600/45 dark:stroke-sky-400/50",
  },
  violet: {
    body: "fill-violet-500/20 stroke-violet-600 dark:fill-violet-400/20 dark:stroke-violet-400",
    cap: "fill-violet-500/35 stroke-violet-600 dark:fill-violet-400/35 dark:stroke-violet-400",
    band: "stroke-violet-600/45 dark:stroke-violet-400/50",
  },
  amber: {
    body: "fill-amber-500/20 stroke-amber-600 dark:fill-amber-400/20 dark:stroke-amber-400",
    cap: "fill-amber-500/35 stroke-amber-600 dark:fill-amber-400/35 dark:stroke-amber-400",
    band: "stroke-amber-600/45 dark:stroke-amber-400/50",
  },
  emerald: {
    body: "fill-emerald-500/20 stroke-emerald-600 dark:fill-emerald-400/20 dark:stroke-emerald-400",
    cap: "fill-emerald-500/35 stroke-emerald-600 dark:fill-emerald-400/35 dark:stroke-emerald-400",
    band: "stroke-emerald-600/45 dark:stroke-emerald-400/50",
  },
  rose: {
    body: "fill-rose-500/20 stroke-rose-600 dark:fill-rose-400/20 dark:stroke-rose-400",
    cap: "fill-rose-500/35 stroke-rose-600 dark:fill-rose-400/35 dark:stroke-rose-400",
    band: "stroke-rose-600/45 dark:stroke-rose-400/50",
  },
  teal: {
    body: "fill-teal-500/20 stroke-teal-600 dark:fill-teal-400/20 dark:stroke-teal-400",
    cap: "fill-teal-500/35 stroke-teal-600 dark:fill-teal-400/35 dark:stroke-teal-400",
    band: "stroke-teal-600/45 dark:stroke-teal-400/50",
  },
  indigo: {
    body: "fill-indigo-500/20 stroke-indigo-600 dark:fill-indigo-400/20 dark:stroke-indigo-400",
    cap: "fill-indigo-500/35 stroke-indigo-600 dark:fill-indigo-400/35 dark:stroke-indigo-400",
    band: "stroke-indigo-600/45 dark:stroke-indigo-400/50",
  },
  orange: {
    body: "fill-orange-500/20 stroke-orange-600 dark:fill-orange-400/20 dark:stroke-orange-400",
    cap: "fill-orange-500/35 stroke-orange-600 dark:fill-orange-400/35 dark:stroke-orange-400",
    band: "stroke-orange-600/45 dark:stroke-orange-400/50",
  },
  cyan: {
    body: "fill-cyan-500/20 stroke-cyan-600 dark:fill-cyan-400/20 dark:stroke-cyan-400",
    cap: "fill-cyan-500/35 stroke-cyan-600 dark:fill-cyan-400/35 dark:stroke-cyan-400",
    band: "stroke-cyan-600/45 dark:stroke-cyan-400/50",
  },
};

function formatNodeStats(node: RelationDiagramNode): string {
  const parts: string[] = [];
  if (node.row_count !== null) {
    parts.push(`${node.approximate ? "~" : ""}${node.row_count.toLocaleString("en-US")} rows`);
  }
  if (node.column_names.length > 0) {
    parts.push(`${node.column_names.length} ${node.column_names.length === 1 ? "col" : "cols"}`);
  }
  return parts.join(" · ");
}

function arrowHeadPoints(tip: SchemaPoint, angle: number): string {
  const len = 8;
  const halfW = 4;
  const x1 = tip.x - len * Math.cos(angle) + halfW * Math.sin(angle);
  const y1 = tip.y - len * Math.sin(angle) - halfW * Math.cos(angle);
  const x2 = tip.x - len * Math.cos(angle) - halfW * Math.sin(angle);
  const y2 = tip.y - len * Math.sin(angle) + halfW * Math.cos(angle);
  return `${tip.x},${tip.y} ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
}

function polylineString(points: readonly SchemaPoint[]): string {
  return points.map((pt) => `${pt.x},${pt.y}`).join(" ");
}

function truncateKeyForPill(label: string, maxWidth: number): string {
  const maxChars = Math.max(8, Math.floor((maxWidth - 16) / 6.7));
  if (label.length <= maxChars) return label;
  return `${label.slice(0, maxChars - 1)}…`;
}

interface RoleEditorPopoverProps {
  node: RelationDiagramNode;
  allResources: readonly RelationDiagramResourceInput[];
  suggested?: boolean;
  suggestedRole?: PackageResourceRole;
  suggestedKey?: string | null;
  edgeLabel?: string;
  reason?: string | null;
  disabled?: boolean;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
  children: ReactNode;
}

function PackageResourceRolePopover({
  node,
  allResources,
  suggested = false,
  suggestedRole,
  suggestedKey,
  edgeLabel,
  reason,
  disabled = false,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
  children,
}: RoleEditorPopoverProps) {
  const [open, setOpen] = useState(false);

  const joinKeyOptions = useMemo(
    () => (node.isTabular ? availableJoinKeysForResource(allResources, node.name) : []),
    [allResources, node.isTabular, node.name],
  );
  const otherTabularResources = useMemo(
    () => allResources.filter((item) => item.name !== node.name && item.column_names.length > 0),
    [allResources, node.name],
  );

  const isLookupLike = node.role === "lookup" || (suggested && suggestedRole === "lookup");
  const activeKey = node.role === "lookup" ? (node.key ?? "") : (suggestedKey ?? "");
  const primaryHasColumns = allResources.some((item) => item.role === "primary" && item.column_names.length > 0);
  const needsManualKey =
    isLookupLike && joinKeyOptions.length === 0 && (node.column_names.length === 0 || !primaryHasColumns);
  const statsText = formatNodeStats(node);

  let joinKeyControl: ReactNode = null;
  if (isLookupLike) {
    let inputEl: ReactNode;
    if (joinKeyOptions.length > 0) {
      inputEl = (
        <Select
          disabled={disabled}
          value={activeKey}
          onValueChange={(nextKey) => {
            if (suggested && onApplySuggestion) {
              onApplySuggestion(node.name, "lookup", nextKey);
            } else if (onChangeKey) {
              onChangeKey(node.name, nextKey);
            }
          }}
        >
          <SelectTrigger size="sm" className="w-full" aria-label={`Join key for ${node.name}`}>
            <SelectValue placeholder="Choose join key" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {joinKeyOptions.map((opt) => (
                <SelectItem key={opt.key} value={opt.key}>
                  <span>{opt.key}</span>
                  {opt.chained && <span className="ml-1 text-muted-foreground text-xs">via {opt.via}</span>}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      );
    } else if (needsManualKey) {
      inputEl = (
        <Input
          value={activeKey}
          disabled={disabled}
          placeholder="Join key column"
          aria-label={`Join key for ${node.name}`}
          className="h-7 text-xs"
          onChange={(event) => {
            if (onChangeKey) onChangeKey(node.name, event.target.value);
          }}
        />
      );
    } else {
      inputEl = <p className="text-muted-foreground text-xs">No shared columns with primary or joined lookups.</p>;
    }
    joinKeyControl = (
      <div className="flex flex-col gap-1">
        <span className="font-medium text-xs">Join key</span>
        {inputEl}
      </div>
    );
  }

  let popoverBody: ReactNode;
  if (!node.isTabular) {
    popoverBody = (
      <p className="text-muted-foreground text-xs">
        Not a data table — kept alongside the dataset as a reference file.
      </p>
    );
  } else if (node.role === "primary") {
    popoverBody = (
      <div className="flex flex-col gap-2.5">
        <p className="text-muted-foreground text-xs">Main table that other files append rows to or add columns onto.</p>
        {otherTabularResources.length > 0 && onChangeRole && (
          <div className="flex flex-col gap-1">
            <span className="font-medium text-xs">Switch main table</span>
            <Select
              disabled={disabled}
              value={node.name}
              onValueChange={(nextPrimaryName) => {
                if (nextPrimaryName && nextPrimaryName !== node.name) {
                  onChangeRole(nextPrimaryName, "primary");
                  setOpen(false);
                }
              }}
            >
              <SelectTrigger size="sm" className="w-full" aria-label="Switch main table">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={node.name}>{node.name} (Main table)</SelectItem>
                  {otherTabularResources.map((item) => (
                    <SelectItem key={item.name} value={item.name}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    );
  } else {
    popoverBody = (
      <div className="flex flex-col gap-2.5">
        {reason && <p className="text-muted-foreground text-xs leading-relaxed">{reason}</p>}
        {joinKeyControl}

        <Separator />

        <div className="flex flex-col gap-1.5">
          {suggested && onApplySuggestion && (
            <Button
              type="button"
              size="sm"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => {
                onApplySuggestion(node.name, suggestedRole ?? "lookup", suggestedKey ?? joinKeyOptions[0]?.key ?? null);
                setOpen(false);
              }}
            >
              <Check data-icon="inline-start" />
              Apply suggestion
            </Button>
          )}

          {node.role === "aside" && !suggested && onChangeRole && (
            <>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                disabled={Boolean(disabled) || joinKeyOptions.length === 0}
                onClick={() => {
                  onChangeRole(node.name, "lookup", suggestedKey ?? joinKeyOptions[0]?.key ?? null);
                  setOpen(false);
                }}
              >
                <Link2 data-icon="inline-start" />
                Add extra columns (match ID)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-start"
                disabled={disabled}
                onClick={() => {
                  onChangeRole(node.name, "stack");
                  setOpen(false);
                }}
              >
                <Layers data-icon="inline-start" />
                Add more rows (same columns)
              </Button>
            </>
          )}

          {node.role === "stack" && onChangeRole && joinKeyOptions.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => {
                onChangeRole(node.name, "lookup", joinKeyOptions[0]?.key ?? null);
                setOpen(false);
              }}
            >
              <Link2 data-icon="inline-start" />
              Add extra columns (match ID)
            </Button>
          )}

          {onChangeRole && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full justify-start"
              disabled={disabled}
              onClick={() => {
                onChangeRole(node.name, "primary");
                setOpen(false);
              }}
            >
              <Crown data-icon="inline-start" />
              Use as main table
            </Button>
          )}

          {(node.role === "lookup" || node.role === "stack") && onChangeRole && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-full justify-start text-muted-foreground hover:text-foreground"
              disabled={disabled}
              onClick={() => {
                onChangeRole(node.name, "aside");
                setOpen(false);
              }}
            >
              <Link2Off data-icon="inline-start" />
              Keep as reference only
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="center" className="w-72 gap-3 p-3">
        <PopoverHeader>
          <div className="flex items-start justify-between gap-2">
            <PopoverTitle className="break-words text-sm leading-snug">{node.name}</PopoverTitle>
            {suggested ? (
              <Badge
                variant="outline"
                className="shrink-0 border-amber-500/50 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
              >
                Suggested
              </Badge>
            ) : (
              <ResourceRoleBadge role={node.role} />
            )}
          </div>
          <PopoverDescription className="text-xs tabular-nums">
            <span className="uppercase">{node.format}</span>
            {statsText ? ` · ${statsText}` : ""}
            {edgeLabel && isLookupLike ? ` · ${edgeLabel}` : ""}
          </PopoverDescription>
        </PopoverHeader>

        {popoverBody}
      </PopoverContent>
    </Popover>
  );
}

function CylinderSvgGlyph({ node, selected }: { node: SchemaDiagramNodeLayout; selected: boolean }) {
  const palette = NODE_COLOR_CLASSES[node.color];
  const halfW = node.cylinderWidth / 2;
  const halfH = node.cylinderHeight / 2;
  const ry = node.cylinderRy;
  const topY = node.cy - halfH + ry;
  const botY = node.cy + halfH - ry;
  const midY1 = topY + (botY - topY) * 0.36;
  const midY2 = topY + (botY - topY) * 0.7;
  const leftX = node.cx - halfW;
  const rightX = node.cx + halfW;

  const bodyPath = `M ${leftX} ${topY} L ${leftX} ${botY} A ${halfW} ${ry} 0 0 0 ${rightX} ${botY} L ${rightX} ${topY} Z`;
  const shelf1 = `M ${leftX} ${midY1} A ${halfW} ${ry} 0 0 0 ${rightX} ${midY1}`;
  const shelf2 = `M ${leftX} ${midY2} A ${halfW} ${ry} 0 0 0 ${rightX} ${midY2}`;

  const dash = node.suggested ? "4 3" : undefined;

  return (
    <g>
      {selected && (
        <rect
          x={node.hitBox.x}
          y={node.hitBox.y}
          width={node.hitBox.width}
          height={node.hitBox.height}
          rx={10}
          className="fill-primary/[0.07] stroke-primary/65"
          strokeWidth={1.5}
        />
      )}

      {/* Database cylinder body */}
      <path d={bodyPath} strokeWidth={1.6} strokeDasharray={dash} strokeLinejoin="round" className={palette.body} />
      <path d={shelf1} fill="none" strokeWidth={1.1} strokeDasharray={dash} className={palette.band} />
      <path d={shelf2} fill="none" strokeWidth={1.1} strokeDasharray={dash} className={palette.band} />
      <ellipse
        cx={node.cx}
        cy={topY}
        rx={halfW}
        ry={ry}
        strokeWidth={1.6}
        strokeDasharray={dash}
        className={palette.cap}
      />

      {/* Table name below cylinder */}
      <text
        x={node.labelX}
        y={node.labelY}
        textAnchor="middle"
        className={cn(
          "select-none fill-foreground",
          node.kind === "primary" && "font-semibold text-[12px]",
          node.kind === "lookup" && "font-medium text-[11.5px]",
          node.kind === "stack" && "font-medium text-[11px]",
        )}
      >
        {node.labelLines[0] && (
          <tspan x={node.labelX} dy={0}>
            {node.labelLines[0]}
          </tspan>
        )}
        {node.labelLines[1] && (
          <tspan x={node.labelX} dy={14}>
            {node.labelLines[1]}
          </tspan>
        )}
      </text>

      {node.kind === "primary" && (
        <text
          x={node.labelX}
          y={node.labelY + (node.labelLines.length - 1) * 14 + 14}
          textAnchor="middle"
          className="select-none fill-sky-700 font-medium text-[10px] dark:fill-sky-300"
        >
          Main table
        </text>
      )}

      {node.suggested && (
        <text
          x={node.labelX}
          y={node.labelY + (node.labelLines.length - 1) * 14 + 14}
          textAnchor="middle"
          className="select-none fill-amber-700 font-medium text-[10px] dark:fill-amber-300"
        >
          Suggested
        </text>
      )}
    </g>
  );
}

function EdgeSvgGlyph({ edge }: { edge: SchemaDiagramEdgeLayout }) {
  const tip = edge.points[edge.points.length - 1];
  const isStack = edge.kind === "stack";

  let strokeClass = "stroke-muted-foreground/75";
  let arrowFillClass = "fill-muted-foreground/85";
  let pillRectClass = "fill-card stroke-border";
  let pillTextClass = "fill-foreground";

  if (edge.suggested) {
    strokeClass = "stroke-amber-600/80 dark:stroke-amber-400/80";
    arrowFillClass = "fill-amber-600 dark:fill-amber-400";
    pillRectClass = "fill-amber-50 stroke-amber-500/60 dark:fill-amber-950/80 dark:stroke-amber-400/60";
    pillTextClass = "fill-amber-900 dark:fill-amber-200";
  } else if (isStack) {
    strokeClass = "stroke-emerald-600/80 dark:stroke-emerald-400/80";
    arrowFillClass = "fill-emerald-600 dark:fill-emerald-400";
    pillRectClass = "fill-emerald-50 stroke-emerald-500/45 dark:fill-emerald-950/80 dark:stroke-emerald-400/45";
    pillTextClass = "fill-emerald-900 dark:fill-emerald-200";
  }

  const shownText = truncateKeyForPill(edge.label, edge.labelWidth);

  return (
    <g>
      <polyline
        points={polylineString(edge.points)}
        fill="none"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={edge.suggested ? "5 3" : undefined}
        className={strokeClass}
      />
      {tip && <polygon points={arrowHeadPoints(tip, edge.arrowAngle)} className={arrowFillClass} />}
      <rect
        x={edge.labelX - edge.labelWidth / 2}
        y={edge.labelY - edge.labelHeight / 2}
        width={edge.labelWidth}
        height={edge.labelHeight}
        rx={edge.labelHeight / 2}
        strokeWidth={1}
        strokeDasharray={edge.suggested ? "3 2" : undefined}
        className={pillRectClass}
      />
      <text
        x={edge.labelX}
        y={edge.labelY + 3.5}
        textAnchor="middle"
        className={cn("select-none text-[10.5px]", isStack ? "font-medium" : "font-mono", pillTextClass)}
      >
        {shownText}
      </text>
    </g>
  );
}

interface SchemaCanvasProps {
  layout: SchemaDiagramLayout;
  allResources: readonly RelationDiagramResourceInput[];
  selectedResource?: string;
  editable: boolean;
  disabled: boolean;
  onSelectResource?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}

function SchemaSvgCanvas({
  layout,
  allResources,
  selectedResource,
  editable,
  disabled,
  onSelectResource,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: SchemaCanvasProps) {
  const minWidth =
    layout.orientation === "horizontal" && layout.width > 960 ? Math.round(layout.width * 0.65) : undefined;

  return (
    <div className={cn("min-w-0", layout.orientation === "horizontal" && "overflow-x-auto")}>
      <div
        className="relative mx-auto w-full"
        style={{
          maxWidth: layout.width,
          minWidth,
          aspectRatio: `${layout.width} / ${layout.height}`,
        }}
      >
        <svg
          role="img"
          aria-label={layout.ariaLabel}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="block size-full overflow-visible"
        >
          {/* Stack group container under the main table */}
          {layout.stackGroup && (
            <rect
              x={layout.stackGroup.box.x}
              y={layout.stackGroup.box.y}
              width={layout.stackGroup.box.width}
              height={layout.stackGroup.box.height}
              rx={12}
              strokeWidth={1.25}
              strokeDasharray="5 4"
              className="fill-emerald-500/[0.04] stroke-emerald-500/45 dark:fill-emerald-400/[0.05] dark:stroke-emerald-400/40"
            />
          )}

          {/* Arrows & join key pills */}
          {layout.edges.map((edge) => (
            <EdgeSvgGlyph key={edge.id} edge={edge} />
          ))}

          {/* Table cylinder icons & names */}
          {layout.nodes.map((node) => (
            <CylinderSvgGlyph key={node.id} node={node} selected={selectedResource === node.name} />
          ))}
        </svg>

        {/* Accessible native button overlay aligned 1:1 with each cylinder's hitBox */}
        {(editable || onSelectResource) && (
          <div className="pointer-events-none absolute inset-0">
            {layout.nodes.map((node) => {
              const selected = selectedResource === node.name;
              const stats = formatNodeStats(node.node);
              const roleLabel = node.suggested ? "Suggested" : RESOURCE_ROLE_META[node.role].label;
              const titleParts = [node.node.filename || node.name, roleLabel, stats].filter(Boolean);
              const style = {
                left: `${(node.hitBox.x / layout.width) * 100}%`,
                top: `${(node.hitBox.y / layout.height) * 100}%`,
                width: `${(node.hitBox.width / layout.width) * 100}%`,
                height: `${(node.hitBox.height / layout.height) * 100}%`,
              };

              if (editable) {
                return (
                  <PackageResourceRolePopover
                    key={node.id}
                    node={node.node}
                    allResources={allResources}
                    suggested={node.suggested}
                    suggestedRole={node.suggestedRole}
                    suggestedKey={node.suggestedKey}
                    edgeLabel={node.edgeLabel}
                    reason={node.reason}
                    disabled={disabled}
                    onChangeRole={onChangeRole}
                    onChangeKey={onChangeKey}
                    onApplySuggestion={onApplySuggestion}
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      style={style}
                      title={titleParts.join(" · ")}
                      aria-label={`Edit relationship for ${node.displayName} (${roleLabel})`}
                      data-slot="schema-node-button"
                      data-resource={node.name}
                      data-suggested={node.suggested ? "true" : undefined}
                      className="pointer-events-auto absolute cursor-pointer rounded-xl bg-transparent transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:cursor-not-allowed"
                    />
                  </PackageResourceRolePopover>
                );
              }

              return (
                <button
                  key={node.id}
                  type="button"
                  style={style}
                  title={titleParts.join(" · ")}
                  aria-pressed={selected}
                  aria-label={`Select ${node.displayName} (${roleLabel})`}
                  data-slot="schema-node-button"
                  data-resource={node.name}
                  onClick={() => onSelectResource?.(node.name)}
                  className="pointer-events-auto absolute cursor-pointer rounded-xl bg-transparent transition-colors hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function ReferenceChip({
  item,
  allResources,
  selected,
  editable,
  disabled,
  onSelectResource,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
}: {
  item: RelationAsideItem;
  allResources: readonly RelationDiagramResourceInput[];
  selected: boolean;
  editable: boolean;
  disabled: boolean;
  onSelectResource?: (name: string) => void;
  onChangeRole?: (resourceName: string, nextRole: PackageResourceRole, preferredKey?: string | null) => void;
  onChangeKey?: (resourceName: string, nextKey: string) => void;
  onApplySuggestion?: (resourceName: string, role: PackageResourceRole, key?: string | null) => void;
}) {
  const displayName = cleanResourceStem(item.node.filename || item.node.name);
  const chipClasses = cn(
    "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
    selected
      ? "border-primary/60 bg-primary/10 font-medium text-foreground"
      : "border-border bg-background/80 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
    (editable || onSelectResource) && "cursor-pointer",
  );

  const chipBody = (
    <>
      <FileText className="size-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{displayName}</span>
    </>
  );

  if (editable) {
    return (
      <PackageResourceRolePopover
        node={item.node}
        allResources={allResources}
        suggestedKey={item.suggestedKey}
        reason={item.reason}
        disabled={disabled}
        onChangeRole={onChangeRole}
        onChangeKey={onChangeKey}
        onApplySuggestion={onApplySuggestion}
      >
        <button
          type="button"
          disabled={disabled}
          title={`${item.node.filename || item.node.name} — ${item.reason}`}
          aria-label={`Configure reference file ${displayName}`}
          className={chipClasses}
        >
          {chipBody}
        </button>
      </PackageResourceRolePopover>
    );
  }

  if (onSelectResource) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-pressed={selected}
            aria-label={`Select reference file ${displayName}`}
            onClick={() => onSelectResource(item.node.name)}
            className={chipClasses}
          >
            {chipBody}
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs break-words">
          {item.node.filename || item.node.name}
          {item.reason ? ` · ${item.reason}` : ""}
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <span title={`${item.node.filename || item.node.name} — ${item.reason}`} className={chipClasses}>
      {chipBody}
    </span>
  );
}

/**
 * Lightweight Kaggle-style SVG relationship diagram for a Data Package:
 * - Main table cylinder in the centre, lookup cylinders around it with straight key-labelled arrows
 * - Stacked files grouped under the main table labelled `"more rows"`
 * - Reference-only files listed as compact chips beneath (`Reference: data_dictionary`)
 * - Pure deterministic SVG layout (no React Flow), with horizontal view on desktop and vertical view on phone
 */
export function DatasetPackageSchemaDiagram({
  resources,
  suggestion = null,
  combineReport = null,
  detecting = false,
  customized = false,
  selectedResource,
  onSelectResource,
  editable = false,
  disabled = false,
  onChangeRole,
  onChangeKey,
  onApplySuggestion,
  headerAction,
  hideSummary = false,
  borderless = false,
  className,
}: DatasetPackageSchemaDiagramProps) {
  const model = useMemo(
    () => buildRelationDiagramModel(resources, suggestion, combineReport),
    [resources, suggestion, combineReport],
  );

  const horizontalLayout = useMemo(
    () => buildSchemaDiagramLayout(model, { orientation: "horizontal", includeSuggestions: editable }),
    [model, editable],
  );
  const verticalLayout = useMemo(
    () => buildSchemaDiagramLayout(model, { orientation: "vertical", includeSuggestions: editable }),
    [model, editable],
  );

  const summaryText = useMemo(
    () => formatRelationSummary(model, combineReport, { customized }),
    [model, combineReport, customized],
  );

  const refused = Boolean(combineReport && (combineReport.status === "refused" || combineReport.refusals.length > 0));

  if (detecting) {
    return (
      <div
        role="status"
        aria-label="Detecting relationships"
        className={cn("flex flex-col gap-3 rounded-lg bg-muted/30 p-4 dark:bg-muted/15", className)}
      >
        <div className="flex items-center gap-2 text-muted-foreground text-sm">
          <Spinner />
          <span>Detecting relationships…</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Skeleton className="h-20 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
          <Skeleton className="h-20 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={250}>
      <div className={cn("flex min-w-0 flex-col gap-3", className)} data-slot="package-schema-diagram">
        {!hideSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <p className="font-medium text-foreground text-sm tabular-nums" data-slot="relations-summary">
                {summaryText}
              </p>
              {model.sampled && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge variant="secondary" className="font-normal text-[11px]">
                      Sampled
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent>Match rates were estimated from a sample of rows.</TooltipContent>
                </Tooltip>
              )}
              {refused && (
                <Badge
                  variant="outline"
                  className="gap-1 border-amber-500/40 bg-amber-500/10 font-normal text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle data-icon="inline-start" aria-hidden="true" />
                  Combination refused
                </Badge>
              )}
            </div>
            {headerAction && <div className="shrink-0">{headerAction}</div>}
          </div>
        )}

        <div
          data-slot="schema-diagram-band"
          className={cn(
            "flex min-w-0 flex-col gap-3 rounded-lg bg-muted/35 p-3 sm:p-4 dark:bg-muted/20",
            !borderless && "border border-border",
          )}
        >
          {horizontalLayout.nodes.length === 0 ? (
            <div className="rounded-lg border border-dashed px-3 py-6 text-center text-muted-foreground text-xs">
              No primary table selected
            </div>
          ) : (
            <>
              {/* Desktop / tablet landscape Kaggle-style SVG */}
              <div className="hidden sm:block" data-slot="schema-svg-horizontal">
                <SchemaSvgCanvas
                  layout={horizontalLayout}
                  allResources={resources}
                  selectedResource={selectedResource}
                  editable={editable}
                  disabled={disabled}
                  onSelectResource={onSelectResource}
                  onChangeRole={onChangeRole}
                  onChangeKey={onChangeKey}
                  onApplySuggestion={onApplySuggestion}
                />
              </div>

              {/* Phone vertical SVG (fits 390px cleanly without horizontal page scroll) */}
              <div className="block sm:hidden" data-slot="schema-svg-vertical">
                <SchemaSvgCanvas
                  layout={verticalLayout}
                  allResources={resources}
                  selectedResource={selectedResource}
                  editable={editable}
                  disabled={disabled}
                  onSelectResource={onSelectResource}
                  onChangeRole={onChangeRole}
                  onChangeKey={onChangeKey}
                  onApplySuggestion={onApplySuggestion}
                />
              </div>
            </>
          )}

          {/* Visually hidden structured list of all package relations for screen readers */}
          <ul className="sr-only" aria-label="Table relationships" data-slot="schema-relations-sr-list">
            {model.primary && <li>Main table: {cleanResourceStem(model.primary.filename || model.primary.name)}</li>}
            {horizontalLayout.relations.map((rel) => (
              <li key={`${rel.kind}:${rel.resourceName}:${rel.targetName ?? ""}`}>{rel.text}</li>
            ))}
          </ul>

          {editable && (
            <p className="text-muted-foreground text-xs">
              Click any table cylinder or reference chip to change its role, join key, or main table.
            </p>
          )}

          {editable && model.secondaryStackGroups.length > 0 && (
            <div
              className="flex min-w-0 flex-col gap-2 border-border/70 border-t pt-2.5"
              data-slot="relations-secondary-stacks"
            >
              <div className="flex items-center gap-1.5">
                <Layers className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="font-medium text-muted-foreground text-xs">Stackable file groups</span>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                {model.secondaryStackGroups.map((group: RelationSecondaryStackGroup) => (
                  <div
                    key={group.head.name}
                    className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-dashed bg-background/70 px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="break-words font-medium text-foreground">{group.head.name}</span>
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/10 font-normal text-[10px] text-emerald-900 dark:text-emerald-200"
                        >
                          Stack head
                        </Badge>
                        <span className="text-muted-foreground tabular-nums">{group.members.length + 1} files</span>
                      </div>
                      {onChangeRole && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={disabled}
                          onClick={() => onChangeRole(group.head.name, "primary")}
                        >
                          Set as primary
                        </Button>
                      )}
                    </div>
                    <p className="break-words text-muted-foreground">
                      Stacks with: {group.members.map((member) => member.name).join(", ")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Reference-only files listed as small chips beneath the diagram */}
          {model.asides.length > 0 && (
            <div
              data-slot="schema-diagram-references"
              className="flex min-w-0 flex-wrap items-center gap-1.5 border-border/70 border-t pt-2.5 text-xs"
            >
              <span className="shrink-0 font-medium text-muted-foreground">Reference:</span>
              {model.asides.map((item) => (
                <ReferenceChip
                  key={item.node.name}
                  item={item}
                  allResources={resources}
                  selected={selectedResource === item.node.name}
                  editable={editable}
                  disabled={disabled}
                  onSelectResource={onSelectResource}
                  onChangeRole={onChangeRole}
                  onChangeKey={onChangeKey}
                  onApplySuggestion={onApplySuggestion}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
