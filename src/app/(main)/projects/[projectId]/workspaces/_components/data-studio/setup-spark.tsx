/** A tiny distribution sketch. Decorative: the numbers beside it carry the meaning. */
export function Spark({ bars, className }: { bars: readonly number[]; className?: string }) {
  const w = bars.length * 5;
  return (
    <svg
      viewBox={`0 0 ${w} 16`}
      className={className ?? "h-4 w-14 text-muted-foreground"}
      aria-hidden
      preserveAspectRatio="none"
    >
      {bars.map((bar, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: bars are positional
        <rect
          key={index}
          x={index * 5}
          y={16 - bar * 16}
          width={4}
          height={bar * 16}
          rx={0.5}
          className="fill-current"
        />
      ))}
    </svg>
  );
}
