const CLOUD_VM_HOME = "/home/ubuntu";

/** Local inbox folder for UI copy. Never returns /home/ubuntu/Songist-Uploads. */
export function inboxFolderLabel(path: string | null | undefined): string {
  const raw = (path ?? "").trim();
  if (!raw) return "~/Songist-Uploads";
  const posix = raw.replace(/\\/g, "/");
  if (posix === CLOUD_VM_HOME || posix.startsWith(`${CLOUD_VM_HOME}/`)) {
    const rest = posix.slice(CLOUD_VM_HOME.length).replace(/^\/+/, "") || "Songist-Uploads";
    return `~/${rest}`;
  }
  const home = posix.match(/^\/(?:Users|home)\/[^/]+\/(.*)$/);
  if (home) return `~/${home[1]}`;
  if (posix.endsWith("/Songist-Uploads") || posix === "Songist-Uploads") return "~/Songist-Uploads";
  if (posix.includes(CLOUD_VM_HOME)) return "~/Songist-Uploads";
  return posix;
}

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
