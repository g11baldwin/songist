/** Quiet / body / lift chapters from mix level (and width). Not verse/chorus. */

export type MixChapterKind = "quiet" | "body" | "lift";

export type MixChapter = {
  startSec: number;
  endSec: number;
  kind: MixChapterKind;
  meanWidth: number;
  meanLevelDb: number;
};

function median(values: number[]): number {
  if (!values.length) return -20;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function classify(level: number, mid: number): MixChapterKind {
  if (level >= mid + 3) return "lift";
  if (level <= mid - 4) return "quiet";
  return "body";
}

type Span = { i0: number; i1: number; kind: MixChapterKind };

export function mixChapters(
  levelDb: number[] | null | undefined,
  width: number[] | null | undefined,
  durationSec: number,
): MixChapter[] {
  if (!levelDb?.length || !(durationSec > 0)) return [];
  const n = levelDb.length;
  const mid = median(levelDb);
  const spans: Span[] = [];
  for (let i = 0; i < n; i++) {
    const kind = classify(levelDb[i], mid);
    const last = spans[spans.length - 1];
    if (last && last.kind === kind) last.i1 = i + 1;
    else spans.push({ i0: i, i1: i + 1, kind });
  }
  return spans.map((span) => {
    const wSlice = width?.length ? width.slice(span.i0, span.i1) : [];
    return {
      startSec: (span.i0 / n) * durationSec,
      endSec: (span.i1 / n) * durationSec,
      kind: span.kind,
      meanWidth: mean(wSlice),
      meanLevelDb: mean(levelDb.slice(span.i0, span.i1)),
    };
  });
}

export function chapterAtTime(chapters: MixChapter[], time: number): MixChapter | null {
  if (!chapters.length) return null;
  const hit = chapters.find((ch) => time >= ch.startSec && time < ch.endSec);
  return hit ?? chapters[chapters.length - 1];
}

export function chapterLabel(kind: MixChapterKind): string {
  if (kind === "lift") return "Lift";
  if (kind === "quiet") return "Quieter stretch";
  return "Body";
}
