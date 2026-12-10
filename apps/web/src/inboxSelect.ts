export function analyzeInboxLabel(filename: string): string {
  const name = filename.trim();
  return name ? `Analyze ${name}` : "Analyze";
}

/** Keep a pick that is still in the inbox. Never use the open/last job filename. */
export function inboxPickAfterTracks(
  tracks: Array<{ filename: string }>,
  current: string | null,
): string | null {
  const names = tracks.map((row) => row.filename).filter(Boolean);
  if (current && names.includes(current)) return current;
  return null;
}
