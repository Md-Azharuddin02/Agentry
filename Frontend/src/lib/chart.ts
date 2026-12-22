/** Whole-number axis marks from 0 up to at least `max`, at most five, in steps of 1, 2, 5, 10, 20… */
export function axisTicks(max: number): number[] {
  let step = 1;
  while (step * 4 < max) step *= String(step).startsWith('2') ? 2.5 : 2;
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

/** SVG path of a smooth line through `points` (x ascending) that never rises or dips past them. */
export function smoothPath(points: [x: number, y: number][]): string {
  const slopes = points.slice(1).map(([x, y], i) => {
    const [px, py] = points[i] ?? [0, 0];
    return (y - py) / (x - px);
  });
  // The curve is flat at every peak and dip, which is what stops it overshooting.
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1] ?? slopes[i] ?? 0;
    const after = slopes[i] ?? before;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points
    .map(([x, y], i) => {
      const previous = points[i - 1];
      if (!previous) return `M${x},${y}`;
      const third = (x - previous[0]) / 3;
      const from = `${previous[0] + third},${previous[1] + (tangents[i - 1] ?? 0) * third}`;
      return `C${from} ${x - third},${y - (tangents[i] ?? 0) * third} ${x},${y}`;
    })
    .join('');
}
