const CLOUD_VM_HOME = "/home/ubuntu";

export type InboxLike = {
  thisComputer?: boolean;
  dropPath?: string | null;
  inboxPath?: string | null;
  inboxLabel?: string | null;
  dataPath?: string | null;
  tracks?: Array<{ filename: string; bytes: number; mtime: number }>;
};

/** Browser is on this machine (not a tunneled cloud preview URL). */
export function isLocalAppHost(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}

/** Cloud-VM API. Mac UI must not list or fetch these tracks. */
export function isCloudInbox(inbox: InboxLike | null | undefined): boolean {
  if (!inbox) return false;
  if (inbox.thisComputer === false) return true;
  const blob = [inbox.dataPath, inbox.inboxPath, inbox.dropPath, inbox.inboxLabel]
    .filter((part) => part)
    .join(" ");
  return blob.includes(CLOUD_VM_HOME) || blob.includes("/agent/") || blob.includes("/cursor/stores");
}

export function shouldFetchInbox(
  hostname: string,
  health?: { thisComputer?: boolean } | null,
): boolean {
  if (!isLocalAppHost(hostname)) return false;
  if (health && health.thisComputer === false) return false;
  return true;
}

/** Jobs folder label. Never an ubuntu /agent /cursor path. */
export function libraryPathLabel(path: string | null | undefined): string {
  const raw = (path ?? "").trim();
  if (!raw) return "services/analyze/data/jobs";
  const posix = raw.replace(/\\/g, "/");
  if (
    posix.includes(CLOUD_VM_HOME) ||
    posix.includes("/agent/") ||
    posix.includes("/cursor/stores")
  ) {
    return "services/analyze/data/jobs";
  }
  return inboxFolderLabel(posix);
}

export function visibleInboxTracks(
  inbox: InboxLike | null | undefined,
): Array<{ filename: string; bytes: number; mtime: number }> {
  if (!inbox || isCloudInbox(inbox)) return [];
  return inbox.tracks ?? [];
}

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
