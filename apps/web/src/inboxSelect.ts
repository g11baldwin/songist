const CLOUD_VM_HOME = "/home/ubuntu";

export const LOCAL_APP_URL = "http://127.0.0.1:5173";
export const SONGIST_UI_PORT = "5173";

/** Shown on Try Live / preview / Cursor ports like 52379. That is not Songist on the Mac. */
export const REMOTE_UI_MESSAGE =
  "Ignore http://localhost:52379 — that is Cursor/Try Live, not Songist. On your Mac run uvicorn on port 8000, then npm run dev, and open http://127.0.0.1:5173.";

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

/** Origin (or hostname) is loopback http(s), e.g. http://127.0.0.1:5173. */
export function isLocalOrigin(originOrHost: string): boolean {
  const raw = originOrHost.trim();
  if (!raw) return false;
  try {
    const url = raw.includes("://") ? new URL(raw) : new URL(`http://${raw}`);
    return isLocalAppHost(url.hostname);
  } catch {
    return isLocalAppHost(raw);
  }
}

/** Songist Vite only: loopback on port 5173. :52379 is Cursor/Try Live, not our stack. */
export function isSongistLocalOrigin(originOrHost: string): boolean {
  const raw = originOrHost.trim();
  if (!raw) return false;
  try {
    const url = raw.includes("://") ? new URL(raw) : new URL(`http://${raw}`);
    if (!isLocalAppHost(url.hostname)) return false;
    const port = url.port || (url.protocol === "https:" ? "443" : "80");
    return port === SONGIST_UI_PORT;
  } catch {
    return false;
  }
}

/** Cloud-VM API. Mac UI must not list or fetch these tracks. */
export function isCloudInbox(inbox: InboxLike | null | undefined): boolean {
  if (!inbox) return false;
  if (inbox.thisComputer !== true) return true;
  const blob = [inbox.dataPath, inbox.inboxPath, inbox.dropPath, inbox.inboxLabel]
    .filter((part) => part)
    .join(" ");
  return blob.includes(CLOUD_VM_HOME) || blob.includes("/agent/") || blob.includes("/cursor/stores");
}

/** Files ready only on http://127.0.0.1:5173 (or localhost:5173) with a local API. */
export function shouldFetchInbox(
  origin: string,
  health?: { thisComputer?: boolean } | null,
): boolean {
  return isSongistLocalOrigin(origin) && health?.thisComputer === true;
}

export function remoteUiMessage(
  origin: string,
  health?: { thisComputer?: boolean } | null,
): string | null {
  if (shouldFetchInbox(origin, health)) return null;
  if (isSongistLocalOrigin(origin) && health == null) return null;
  return REMOTE_UI_MESSAGE;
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
  origin?: string,
  health?: { thisComputer?: boolean } | null,
): Array<{ filename: string; bytes: number; mtime: number }> {
  if (origin != null && !shouldFetchInbox(origin, health)) return [];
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
