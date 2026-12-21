/** Open-position guitar shapes, strings high e → low E. -1 mute, 0 open. */

export type ChordShape = {
  label: string;
  frets: number[];
};

const SHAPES: Record<string, number[]> = {
  C: [0, 1, 0, 2, 3, -1],
  G: [3, 0, 0, 0, 2, 3],
  Am: [0, 1, 2, 2, 0, -1],
  A: [0, 2, 2, 2, 0, -1],
  D: [2, 3, 2, 0, -1, -1],
  Dm: [1, 3, 2, 0, -1, -1],
  E: [0, 0, 1, 2, 2, 0],
  Em: [0, 0, 0, 2, 2, 0],
  F: [1, 1, 2, 3, 3, 1],
  Bm: [2, 3, 4, 4, 2, -1],
};

export function chordShape(label: string): ChordShape | null {
  const key = (label || "").replace(/\s+/g, "");
  const frets = SHAPES[key];
  if (frets) return { label: key, frets };
  if (key.endsWith("maj") && SHAPES[key.slice(0, -3)]) {
    return { label: key.slice(0, -3), frets: SHAPES[key.slice(0, -3)] };
  }
  return null;
}

export function uniqueChordLabels(labels: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of labels) {
    const label = raw.trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    out.push(label);
  }
  return out;
}
