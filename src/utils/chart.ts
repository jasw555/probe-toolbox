export function createLineSegments(values: Array<number | null>, maximum: number = 100): string[] {
  const segments: string[] = [];
  let points: string[] = [];
  function flush(): void { if (points.length) segments.push(points.join(' ')); points = []; }
  values.forEach((value: number | null, index: number): void => {
    if (value === null || !Number.isFinite(value)) { flush(); return; }
    const x = 32 + index / Math.max(values.length - 1, 59) * 603;
    const y = 175 - Math.max(0, value) / maximum * 150;
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  flush();
  return segments;
}
