import {
  copyrightMark,
  displayPro,
  draftSheetMeta,
  formatCreatedDate,
  normalizeSheetMeta,
  sheetCreditParts,
  type SheetMeta,
} from "./sheetMeta.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (JSON.stringify(got) !== JSON.stringify(expected)) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(normalizeSheetMeta(null).pro, "none", "empty defaults to no PRO");
assertEqual(normalizeSheetMeta({ authors: "  Ada, Bob  " }).authors, "Ada, Bob", "trim authors");
assertEqual(normalizeSheetMeta({ dateCreated: "12/22/2026" }).dateCreated, "", "reject non-ISO dates");
assertEqual(normalizeSheetMeta({ pro: "BMI" }).pro, "BMI", "keep BMI");
assertEqual(normalizeSheetMeta({ pro: "ascap" as SheetMeta["pro"] }).pro, "none", "unknown PRO falls back");
assertEqual(
  normalizeSheetMeta({ pro: "other", proName: "  GEMA  " }).proName,
  "GEMA",
  "other PRO name",
);
assertEqual(normalizeSheetMeta({ pro: "ASCAP", proName: "GEMA" }).proName, "", "named PRO drops other");

assertEqual(draftSheetMeta(null, "2026-12-22T14:00:00Z").dateCreated, "2026-12-22", "draft date from job");
assertEqual(
  draftSheetMeta({ dateCreated: "2025-01-02" }, "2026-12-22T14:00:00Z").dateCreated,
  "2025-01-02",
  "saved date wins",
);

assertEqual(formatCreatedDate("2026-12-22"), "December 22, 2026", "long date");
assertEqual(copyrightMark({ authors: "Ada", dateCreated: "2026-12-22", copyrighted: true, pro: "none" }), "© 2026 Ada", "© year authors");
assertEqual(copyrightMark({ authors: "", dateCreated: "", copyrighted: true, pro: "none" }), "©", "bare ©");
assertEqual(copyrightMark({ authors: "Ada", dateCreated: "2026-12-22", copyrighted: false, pro: "none" }), "", "no © when not copyrighted");
assertEqual(displayPro({ authors: "", dateCreated: "", copyrighted: false, pro: "none" }), "Not with a PRO", "none");
assertEqual(displayPro({ authors: "", dateCreated: "", copyrighted: false, pro: "ASCAP" }), "ASCAP", "ASCAP");
assertEqual(
  displayPro({ authors: "", dateCreated: "", copyrighted: false, pro: "other", proName: "GEMA" }),
  "GEMA",
  "other name",
);

assertEqual(sheetCreditParts(null), [], "blank meta prints nothing");
assertEqual(
  sheetCreditParts({ authors: "Ada Lovelace", dateCreated: "2026-12-22", copyrighted: true, pro: "BMI" }),
  ["Ada Lovelace", "December 22, 2026", "© 2026 Ada Lovelace", "BMI"],
  "full credits",
);
assertEqual(
  sheetCreditParts({ authors: "Ada", dateCreated: "", copyrighted: false, pro: "none" }),
  ["Ada", "Not with a PRO"],
  "authors still print PRO status",
);
