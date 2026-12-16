export const PAST_VISIBLE = 5;

export function clampIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(length - 1, index));
}

export function stepIndex(index: number, delta: number, length: number): number {
  return clampIndex(index + delta, length);
}

export function indexOfJob(jobs: Array<{ id: string }>, id: string | null | undefined): number {
  if (!id) return 0;
  const found = jobs.findIndex((row) => row.id === id);
  return found >= 0 ? found : 0;
}

/** Keep a pick that is still in the list; otherwise the open job, else the newest row. */
export function selectedPastId(
  jobs: Array<{ id: string }>,
  current: string | null | undefined,
  openJobId?: string | null,
): string | null {
  if (current && jobs.some((row) => row.id === current)) return current;
  if (openJobId && jobs.some((row) => row.id === openJobId)) return openJobId;
  return jobs[0]?.id ?? null;
}
