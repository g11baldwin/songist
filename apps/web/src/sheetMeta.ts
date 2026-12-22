export const PRO_OPTIONS = [
  { id: "none", label: "Not with a PRO" },
  { id: "ASCAP", label: "ASCAP" },
  { id: "BMI", label: "BMI" },
  { id: "SESAC", label: "SESAC" },
  { id: "SOCAN", label: "SOCAN" },
  { id: "PRS", label: "PRS" },
  { id: "GMR", label: "GMR" },
  { id: "other", label: "Other…" },
] as const;

export type ProOrg = (typeof PRO_OPTIONS)[number]["id"];

export type SheetMeta = {
  authors: string;
  dateCreated: string;
  copyrighted: boolean;
  pro: ProOrg;
  proName?: string;
};

const PRO_IDS = new Set<string>(PRO_OPTIONS.map((row) => row.id));
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function emptySheetMeta(): SheetMeta {
  return { authors: "", dateCreated: "", copyrighted: false, pro: "none", proName: "" };
}

export function isoDateFromStamp(stamp?: string | null): string {
  if (!stamp) return "";
  const match = stamp.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
}

export function parsePro(raw: unknown): ProOrg {
  return typeof raw === "string" && PRO_IDS.has(raw) ? (raw as ProOrg) : "none";
}

export function normalizeSheetMeta(raw?: Partial<SheetMeta> | null): SheetMeta {
  const authors = String(raw?.authors ?? "").trim().slice(0, 200);
  const dateCreated = String(raw?.dateCreated ?? "").trim();
  return {
    authors,
    dateCreated: DATE_RE.test(dateCreated) ? dateCreated : "",
    copyrighted: Boolean(raw?.copyrighted),
    pro: parsePro(raw?.pro),
    proName: parsePro(raw?.pro) === "other" ? String(raw?.proName ?? "").trim().slice(0, 80) : "",
  };
}

export function draftSheetMeta(raw?: Partial<SheetMeta> | null, createdAt?: string | null): SheetMeta {
  const meta = normalizeSheetMeta(raw);
  if (!meta.dateCreated) meta.dateCreated = isoDateFromStamp(createdAt);
  return meta;
}

export function formatCreatedDate(iso: string): string {
  if (!DATE_RE.test(iso)) return iso;
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function displayPro(meta: SheetMeta): string {
  if (meta.pro === "none") return "Not with a PRO";
  if (meta.pro === "other") return meta.proName?.trim() || "Other PRO";
  return meta.pro;
}

export function copyrightMark(meta: SheetMeta): string {
  if (!meta.copyrighted) return "";
  const year = DATE_RE.test(meta.dateCreated) ? meta.dateCreated.slice(0, 4) : "";
  if (year && meta.authors) return `© ${year} ${meta.authors}`;
  if (year) return `© ${year}`;
  if (meta.authors) return `© ${meta.authors}`;
  return "©";
}

/** Printable credit parts under the title. Empty until the writer fills something. */
export function sheetCreditParts(raw?: Partial<SheetMeta> | null): string[] {
  const meta = normalizeSheetMeta(raw);
  const filled =
    Boolean(meta.authors) ||
    Boolean(meta.dateCreated) ||
    meta.copyrighted ||
    meta.pro !== "none";
  if (!filled) return [];
  const parts: string[] = [];
  if (meta.authors) parts.push(meta.authors);
  if (meta.dateCreated) parts.push(formatCreatedDate(meta.dateCreated));
  const copy = copyrightMark(meta);
  if (copy) parts.push(copy);
  parts.push(displayPro(meta));
  return parts;
}
