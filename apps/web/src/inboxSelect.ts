import type { JobSummary } from "./api.ts";
import { isDemoFixture, uniqueJobSummaries } from "./jobLibrary.ts";

const CLOUD_VM_HOME = "/home/ubuntu";

export const LOCAL_APP_URL = "http://127.0.0.1:5174";
export const SONGIST_UI_PORT = "5174";
/** 5174 is Songist Vite. 5173 is kept if Cursor is not occupying it. 52379 is Try Live. */
export const SONGIST_UI_PORTS = new Set(["5174", "5173"]);
export const LOCAL_JOBS_DIR = "~/Songist-Data/jobs";
/** If Chrome still says services/analyze/data/jobs, this tab is leftover Cursor, not this Vite. */
export const PAST_EMPTY_COPY =
  "No mixes listed on this Mac yet. They live in ~/Songist-Data/jobs.";

/** Shown on Try Live / preview / Cursor ports like 52379. */
export const REMOTE_UI_MESSAGE =
  "This tab is Cursor/Try Live, not Songist. On your Mac run uvicorn on port 8000, then npm run dev in apps/web, and open the Local URL Vite prints (http://127.0.0.1:5174). Ignore http://127.0.0.1:5173 and :52379 if Cursor still owns them.";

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

/** RFC1918 IPv4. Chrome on the Mac may open a LAN IP, not 127.0.0.1. */
export function isPrivateLanHost(hostname: string): boolean {
  const match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some((n) => n > 255)) return false;
  const [a, b] = octets;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/** Loopback or this computer's LAN IP — still not a Cursor preview host. */
export function isSongistUiHost(hostname: string): boolean {
  return isLocalAppHost(hostname) || isPrivateLanHost(hostname);
}

/** Origin (or hostname) is loopback http(s), e.g. http://127.0.0.1:5174. */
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

/** Songist Vite: loopback or RFC1918 on 5174 (or 5173 if Vite has it). :52379 is Cursor. */
export function isSongistLocalOrigin(originOrHost: string): boolean {
  const raw = originOrHost.trim();
  if (!raw) return false;
  try {
    const url = raw.includes("://") ? new URL(raw) : new URL(`http://${raw}`);
    if (!isSongistUiHost(url.hostname)) return false;
    const port = url.port || (url.protocol === "https:" ? "443" : "80");
    return SONGIST_UI_PORTS.has(port);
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

/** Files ready: Songist Vite on this computer. Skip when health says the API is a cloud VM. */
export function shouldFetchInbox(
  origin: string,
  health?: { thisComputer?: boolean } | null,
): boolean {
  if (!isSongistLocalOrigin(origin)) return false;
  if (health?.thisComputer === false) return false;
  return true;
}

/** Past: fetch GET /jobs on Songist Vite even if /health is late or thisComputer is missing. */
export function shouldFetchPastJobs(
  origin: string,
  _health?: { thisComputer?: boolean } | null,
): boolean {
  return isSongistLocalOrigin(origin);
}

/** Inspect/focus heisenbug: refetch when /health thisComputer actually arrives or flips. */
export function shouldRefetchPastOnHealth(
  previous: { thisComputer?: boolean } | null | undefined,
  next: { thisComputer?: boolean } | null | undefined,
): boolean {
  if (next == null) return false;
  return previous?.thisComputer !== next.thisComputer;
}

export function remoteUiMessage(
  origin: string,
  _health?: { thisComputer?: boolean } | null,
): string | null {
  if (isSongistLocalOrigin(origin)) return null;
  return REMOTE_UI_MESSAGE;
}

/** Jobs folder label. Mac default is ~/Songist-Data/jobs. Never an ubuntu /agent /cursor path. */
export function libraryPathLabel(path: string | null | undefined): string {
  const raw = (path ?? "").trim();
  if (!raw) return LOCAL_JOBS_DIR;
  const posix = raw.replace(/\\/g, "/");
  if (
    posix.includes(CLOUD_VM_HOME) ||
    posix.includes("/agent/") ||
    posix.includes("/cursor/stores")
  ) {
    return LOCAL_JOBS_DIR;
  }
  return inboxFolderLabel(posix);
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

export function visibleInboxTracks(
  inbox: InboxLike | null | undefined,
  origin?: string,
  health?: { thisComputer?: boolean } | null,
): Array<{ filename: string; bytes: number; mtime: number }> {
  if (origin != null && !isSongistLocalOrigin(origin)) return [];
  if (health?.thisComputer === false) return [];
  if (!inbox || isCloudInbox(inbox)) return [];
  return (inbox.tracks ?? []).filter((track) => !isDemoFixture(track.filename));
}

export type LibraryLike = {
  thisComputer?: boolean;
  dataPath?: string | null;
  jobs?: Array<{ id: string; filename?: string }>;
};

/** Cloud-VM /jobs. Mac UI must not list leftover agent jobs. */
export function isCloudLibrary(library: LibraryLike | null | undefined): boolean {
  if (!library) return true;
  const path = (library.dataPath ?? "").replace(/\\/g, "/");
  if (path.includes(CLOUD_VM_HOME) || path.includes("/agent/") || path.includes("/cursor/stores")) {
    return true;
  }
  if (library.thisComputer === true) return false;
  const macHome = path.startsWith("/Users/") || path.includes("/Songist-Data/");
  if (macHome && (library.jobs?.length ?? 0) > 0) return false;
  return true;
}

/** Past analyses on Songist Vite. Trust GET /jobs rows, not /health. */
export function visiblePastJobs<T extends { id: string; filename?: string }>(
  library: { thisComputer?: boolean; dataPath?: string | null; jobs?: T[] } | null | undefined,
  origin?: string,
  _health?: { thisComputer?: boolean } | null,
): T[] {
  if (origin != null && !isSongistLocalOrigin(origin)) return [];
  if (!library || isCloudLibrary(library)) return [];
  return (library.jobs ?? []).filter((row) => !isDemoFixture(row.filename));
}

/** Past scroller rows: visible on this Vite, demos dropped, same mix once. */
export function uniquePastJobs(
  library: { thisComputer?: boolean; dataPath?: string | null; jobs?: JobSummary[] } | null | undefined,
  origin?: string,
  health?: { thisComputer?: boolean } | null,
): JobSummary[] {
  return uniqueJobSummaries(visiblePastJobs(library, origin, health));
}
