import {
  analyzeInboxLabel,
  inboxFolderLabel,
  inboxPickAfterTracks,
  isCloudInbox,
  isLocalAppHost,
  libraryPathLabel,
  shouldFetchInbox,
  visibleInboxTracks,
} from "./inboxSelect.ts";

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

assertEqual(
  inboxFolderLabel("/home/ubuntu/Songist-Uploads"),
  "~/Songist-Uploads",
  "cloud VM path never shown",
);
assertEqual(
  inboxFolderLabel("/Users/gary/Songist-Uploads"),
  "~/Songist-Uploads",
  "Mac home becomes tilde",
);
assertEqual(inboxFolderLabel(""), "~/Songist-Uploads", "empty uses the local default");
assertEqual(inboxFolderLabel(null), "~/Songist-Uploads", "missing uses the local default");
if (inboxFolderLabel("/home/ubuntu/Songist-Uploads").includes("/home/ubuntu")) {
  throw new Error("inboxFolderLabel leaked /home/ubuntu");
}

assertEqual(isLocalAppHost("127.0.0.1"), true, "loopback is local");
assertEqual(isLocalAppHost("localhost"), true, "localhost is local");
assertEqual(isLocalAppHost("::1"), true, "ipv6 loopback is local");
assertEqual(isLocalAppHost("preview.cursor.com"), false, "tunneled preview is not local");
assertEqual(isLocalAppHost("songist.try-live.example"), false, "try-live host is not local");

assertEqual(
  shouldFetchInbox("127.0.0.1", { thisComputer: true }),
  true,
  "Mac localhost + local API may fetch inbox",
);
assertEqual(
  shouldFetchInbox("127.0.0.1", { thisComputer: false }),
  false,
  "Mac localhost must not fetch a cloud-VM inbox",
);
assertEqual(
  shouldFetchInbox("preview.cursor.com", { thisComputer: true }),
  false,
  "non-localhost UI must not fetch inbox",
);
assertEqual(shouldFetchInbox("127.0.0.1", null), true, "localhost can try inbox before health");

assertEqual(
  isCloudInbox({ thisComputer: false, tracks: [{ filename: "Lost_5-short.wav", bytes: 1, mtime: 0 }] }),
  true,
  "cloud flag hides inbox even if tracks arrived",
);
assertEqual(
  isCloudInbox({
    thisComputer: true,
    dataPath: "/Users/gary/songist/services/analyze/data/jobs",
    tracks: [{ filename: "mix.wav", bytes: 1, mtime: 0 }],
  }),
  false,
  "Mac API inbox is local",
);
assertEqual(
  isCloudInbox({
    dataPath: "/agent/repos/songist/services/analyze/data/jobs",
    tracks: [{ filename: "Lost_5-short.wav", bytes: 1, mtime: 0 }],
  }),
  true,
  "agent repo path is a cloud inbox",
);

const cloudTracks = visibleInboxTracks({
  thisComputer: false,
  tracks: [
    { filename: "Lost_5-short.wav", bytes: 1, mtime: 0 },
    { filename: "other.wav", bytes: 1, mtime: 0 },
  ],
});
assertEqual(cloudTracks.length, 0, "cloud VM files never list in the UI");
assertEqual(
  visibleInboxTracks({
    thisComputer: true,
    tracks: [{ filename: "mix.wav", bytes: 1, mtime: 0 }],
  }).length,
  1,
  "local Mac folder still lists",
);

assertEqual(
  libraryPathLabel("/agent/repos/songist/services/analyze/data/jobs"),
  "services/analyze/data/jobs",
  "cloud jobs path never shown",
);
assertEqual(
  libraryPathLabel("/home/ubuntu/songist/services/analyze/data/jobs"),
  "services/analyze/data/jobs",
  "ubuntu jobs path never shown",
);
assertEqual(
  libraryPathLabel("/Users/gary/songist/services/analyze/data/jobs"),
  "~/songist/services/analyze/data/jobs",
  "Mac jobs path is local",
);

console.log("inboxSelect tests ok");
