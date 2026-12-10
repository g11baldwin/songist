import { analyzeInboxLabel, inboxPickAfterTracks } from "./inboxSelect.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(analyzeInboxLabel("other.wav"), "Analyze other.wav", "button follows other.wav");
assertEqual(
  analyzeInboxLabel("Lost_5-short.wav"),
  "Analyze Lost_5-short.wav",
  "Lost_5-short only when that row is the file",
);
assertEqual(analyzeInboxLabel("  "), "Analyze", "blank stays Analyze");

const tracks = [{ filename: "other.wav" }, { filename: "Lost_5-short.wav" }];
assertEqual(inboxPickAfterTracks(tracks, null), null, "do not default to Lost_5-short");
assertEqual(inboxPickAfterTracks(tracks, "other.wav"), "other.wav", "keep the clicked file");
assertEqual(
  inboxPickAfterTracks([{ filename: "other.wav" }], "Lost_5-short.wav"),
  null,
  "drop a pick that left the inbox even if last job was Lost_5-short",
);

console.log("inboxSelect tests ok");
