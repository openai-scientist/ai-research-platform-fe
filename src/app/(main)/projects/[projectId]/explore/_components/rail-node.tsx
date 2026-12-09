import type { CSSProperties, ReactNode } from "react";

import { cn } from "cn";

import { RAIL_GUTTER, type RailGuide } from "./rail-model";

const HALF = RAIL_GUTTER / 2;
const GAP = 8;

/** Where a node's own line starts and stops: `"edge"` is the node's own edge, `"mid"` the centre of its icon. */
export interface OwnLine {
  from: "edge" | "mid";
  to: "edge" | "mid" | "none";
  dark: boolean;
}

const lineTone = (dark: boolean) => (dark ? "bg-foreground/35" : "bg-border");

/**
 * One node of the rail: an icon centred in a fixed gutter, the continuous line through the middle of that gutter, the
 * lines of lanes that pass beside it, an elbow when it starts a branch, and its content to the right.
 */
export function RailNode({
  lane,
  guides = [],
  line,
  elbow,
  icon,
  className,
  children,
}: {
  lane: number;
  guides?: readonly RailGuide[];
  line: OwnLine;
  /** Draws the elbow joining this node to the line of the lane before; its tone follows `line.dark`. */
  elbow?: boolean;
  icon: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const style: CSSProperties = { paddingLeft: (lane + 1) * RAIL_GUTTER + GAP };
  const ownTop = line.from === "mid" ? "50%" : 0;
  const ownBottom = line.to === "mid" ? "50%" : 0;

  return (
    <div className={cn("relative min-w-0 py-1", className)} style={style}>
      {guides.map(
        (guide, index) =>
          guide.open && (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: one guide per lane, the lane is its identity
              key={index}
              aria-hidden="true"
              className={cn("absolute top-0 bottom-0 w-px", lineTone(guide.dark))}
              style={{ left: index * RAIL_GUTTER + HALF }}
            />
          ),
      )}
      {line.to !== "none" && (
        <span
          aria-hidden="true"
          className={cn("absolute w-px", lineTone(line.dark))}
          style={{ left: lane * RAIL_GUTTER + HALF, top: ownTop, bottom: ownBottom }}
        />
      )}
      {elbow && lane > 0 && (
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-0 h-1/2 rounded-bl-lg border-b border-l",
            line.dark ? "border-foreground/35" : "border-border",
          )}
          style={{ left: (lane - 1) * RAIL_GUTTER + HALF, width: RAIL_GUTTER - 4 }}
        />
      )}
      <span
        className="absolute top-1/2 z-10 grid -translate-y-1/2 place-items-center"
        style={{ left: lane * RAIL_GUTTER, width: RAIL_GUTTER }}
      >
        {icon}
      </span>
      {children}
    </div>
  );
}
