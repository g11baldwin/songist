import {
  inboxFolderLabel,
  isCloudInbox,
  isCloudLibrary,
  isLocalAppHost,
  isLocalOrigin,
  isPrivateLanHost,
  isSongistLocalOrigin,
  libraryPathLabel,
  LOCAL_JOBS_DIR,
  PAST_EMPTY_COPY,
  REMOTE_UI_MESSAGE,
  remoteUiMessage,
  shouldFetchInbox,
  shouldFetchPastJobs,
  shouldRefetchPastOnHealth,
  uniquePastJobs,
  visibleInboxTracks,
  visiblePastJobs,
} from "./inboxSelect.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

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

assertEqual(isLocalOrigin("http://127.0.0.1:5174"), true, "local vite origin");
assertEqual(isLocalOrigin("http://localhost:5174"), true, "localhost origin");
assertEqual(isLocalOrigin("http://127.0.0.1:5173"), true, "local vite origin");
assertEqual(isLocalOrigin("http://localhost:5173"), true, "localhost origin");
assertEqual(isLocalOrigin("https://preview.cursor.com"), false, "preview origin is not local");
assertEqual(isSongistLocalOrigin("http://127.0.0.1:5174"), true, "5174 is Songist Vite");
assertEqual(isSongistLocalOrigin("http://localhost:5174"), true, "localhost:5174 is Songist");
assertEqual(isSongistLocalOrigin("http://127.0.0.1:5173"), true, "5173 still counts if Vite has it");
assertEqual(isSongistLocalOrigin("http://localhost:5173"), true, "localhost:5173 is Songist");
assertEqual(isSongistLocalOrigin("http://localhost:52379"), false, "52379 is not Songist");
assertEqual(isSongistLocalOrigin("http://127.0.0.1:52379"), false, "52379 on loopback is still Cursor");
assertEqual(isPrivateLanHost("192.168.1.140"), true, "home LAN");
assertEqual(isPrivateLanHost("10.0.0.5"), true, "10/8 LAN");
assertEqual(isPrivateLanHost("172.16.0.2"), true, "172.16/12 LAN");
assertEqual(isPrivateLanHost("8.8.8.8"), false, "public IPv4 is not LAN");
assertEqual(isPrivateLanHost("preview.cursor.com"), false, "hostname is not LAN");
assertEqual(isSongistLocalOrigin("http://192.168.1.140:5174"), true, "LAN Vite 5174 is this Mac's UI");
assertEqual(isSongistLocalOrigin("http://192.168.1.140:5173"), true, "LAN Vite is this Mac's UI");
assertEqual(isSongistLocalOrigin("http://192.168.1.140:52379"), false, "LAN Try Live is still Cursor");
assertEqual(isSongistLocalOrigin("http://10.0.0.5:5173"), true, "10.x Vite is this computer");
assertEqual(isSongistLocalOrigin("http://8.8.8.8:5173"), false, "public IP Vite is not this computer");

assertEqual(
  shouldFetchInbox("http://127.0.0.1:5174", { thisComputer: true }),
  true,
  "Mac Vite 5174 + local API may fetch inbox",
);
assertEqual(
  shouldFetchInbox("http://127.0.0.1:5173", { thisComputer: true }),
  true,
  "Mac localhost + local API may fetch inbox",
);
assertEqual(
  shouldFetchInbox("http://127.0.0.1:5173", { thisComputer: false }),
  false,
  "Mac localhost must not fetch a cloud-VM inbox",
);
assertEqual(
  shouldFetchInbox("http://127.0.0.1:5173", {}),
  true,
  "loopback Vite fetches Past even if health omitted thisComputer",
);
assertEqual(
  shouldFetchInbox("https://preview.cursor.com", { thisComputer: true }),
  false,
  "non-localhost UI must not fetch inbox",
);
assertEqual(
  shouldFetchInbox("http://127.0.0.1:5173", null),
  true,
  "loopback Vite fetches /jobs before health returns",
);
assertEqual(
  shouldFetchInbox("http://localhost:52379", { thisComputer: true }),
  false,
  "Cursor port 52379 must not fetch inbox even if the API looks local",
);
assertEqual(
  shouldFetchInbox("http://192.168.1.140:5173", { thisComputer: true }),
  true,
  "LAN Vite + local API may fetch inbox and Past",
);
assertEqual(
  shouldFetchInbox("http://192.168.1.140:5173", { thisComputer: false }),
  false,
  "LAN Vite must not fetch a cloud-VM inbox",
);
assertEqual(
  shouldFetchPastJobs("http://127.0.0.1:5174", { thisComputer: false }),
  true,
  "Past fetches /jobs on 5174 even if health.thisComputer is false",
);
assertEqual(
  shouldFetchPastJobs("http://192.168.1.140:5174", { thisComputer: true }),
  true,
  "LAN Vite 5174 still fetches /jobs",
);
assertEqual(
  shouldFetchPastJobs("http://127.0.0.1:5173", { thisComputer: false }),
  true,
  "Past still fetches /jobs on loopback even if health.thisComputer is false",
);
assertEqual(
  shouldFetchPastJobs("http://localhost:52379", { thisComputer: true }),
  false,
  "Cursor port still must not fetch Past",
);
assertEqual(
  shouldFetchInbox("http://192.168.1.140:52379", { thisComputer: true }),
  false,
  "LAN Try Live must not fetch Past",
);

assertEqual(
  remoteUiMessage("https://preview.cursor.com", { thisComputer: true }),
  REMOTE_UI_MESSAGE,
  "Try Live / preview tells Gary to use local uvicorn",
);
assertEqual(
  remoteUiMessage("http://127.0.0.1:5173", { thisComputer: false }),
  null,
  "loopback Vite 5173 is Songist — do not show the Try Live 52379 hint",
);
assertEqual(
  remoteUiMessage("http://127.0.0.1:5174", { thisComputer: true }),
  null,
  "Vite 5174 has no Try Live hint",
);
assertEqual(
  remoteUiMessage("http://127.0.0.1:5173", { thisComputer: true }),
  null,
  "local Mac app has no remote hint",
);
assertEqual(
  remoteUiMessage("http://127.0.0.1:5173", null),
  null,
  "no flash of remote hint while health loads on localhost",
);
assertEqual(
  remoteUiMessage("http://localhost:52379", null),
  REMOTE_UI_MESSAGE,
  "52379 shows the ignore-Cursor-port hint immediately",
);
if (!REMOTE_UI_MESSAGE.includes("52379")) {
  throw new Error("hint must tell Gary to ignore 52379");
}
if (!REMOTE_UI_MESSAGE.includes("Local URL")) {
  throw new Error("hint must say to open the Local URL Vite prints");
}
if (!REMOTE_UI_MESSAGE.includes("127.0.0.1:5174")) {
  throw new Error("hint must point at 127.0.0.1:5174");
}
if (!REMOTE_UI_MESSAGE.includes("127.0.0.1:5173")) {
  throw new Error("hint must say 5173 is Cursor");
}

assertEqual(
  isCloudInbox({ thisComputer: false, tracks: [{ filename: "Lost_5-short.wav", bytes: 1, mtime: 0 }] }),
  true,
  "cloud flag hides inbox even if tracks arrived",
);
assertEqual(
  isCloudInbox({ tracks: [{ filename: "Lost_5-short.wav", bytes: 1, mtime: 0 }] }),
  true,
  "inbox without thisComputer is treated as cloud",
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
  visibleInboxTracks(
    {
      thisComputer: true,
      tracks: [{ filename: "mix.wav", bytes: 1, mtime: 0 }],
    },
    "http://127.0.0.1:5173",
    { thisComputer: true },
  ).length,
  1,
  "local Mac folder still lists",
);
{
  const listed = visibleInboxTracks(
    {
      thisComputer: true,
      tracks: [
        { filename: "other.wav", bytes: 1, mtime: 0 },
        { filename: "demo-mix.wav", bytes: 1, mtime: 0 },
        { filename: "Lost_5-short.wav", bytes: 1, mtime: 0 },
      ],
    },
    "http://127.0.0.1:5173",
    { thisComputer: true },
  );
  assertEqual(listed.length, 1, "demo inbox wavs are not Files ready");
  assertEqual(listed[0]?.filename, "Lost_5-short.wav", "Lost_5-short stays in Files ready");
}
assertEqual(
  visibleInboxTracks(
    {
      thisComputer: true,
      tracks: [{ filename: "Lost_5-short.wav", bytes: 1, mtime: 0 }],
    },
    "https://preview.cursor.com",
    { thisComputer: true },
  ).length,
  0,
  "preview origin never lists Files ready",
);
assertEqual(
  visibleInboxTracks(
    {
      thisComputer: false,
      tracks: [{ filename: "Lost_5-short.wav", bytes: 1, mtime: 0 }],
    },
    "http://127.0.0.1:5173",
    { thisComputer: false },
  ).length,
  0,
  "cloud API never lists Files ready on localhost",
);

assertEqual(
  shouldFetchPastJobs("http://127.0.0.1:5173", null),
  true,
  "Past fetches /jobs on loopback without waiting on health",
);
assertEqual(
  shouldRefetchPastOnHealth(null, { thisComputer: true }),
  true,
  "refetch Past when health first says this computer",
);
assertEqual(
  shouldRefetchPastOnHealth({ thisComputer: true }, { thisComputer: true }),
  false,
  "do not refetch Past on every identical health poll",
);
assertEqual(
  shouldRefetchPastOnHealth({ thisComputer: false }, { thisComputer: true }),
  true,
  "refetch Past when health.thisComputer flips to this Mac",
);
assertEqual(
  shouldRefetchPastOnHealth({ thisComputer: true }, null),
  false,
  "missing health does not refetch",
);

assertEqual(
  isCloudLibrary({ thisComputer: false, jobs: [{ id: "job_x", filename: "c-major-120bpm.wav" }] }),
  true,
  "cloud flag hides leftover jobs",
);
assertEqual(
  isCloudLibrary({ jobs: [{ id: "job_x", filename: "mix.wav" }] }),
  true,
  "library without thisComputer is treated as cloud",
);
assertEqual(
  isCloudLibrary({
    thisComputer: true,
    dataPath: "/Users/gary/songist/services/analyze/data/jobs",
    jobs: [{ id: "job_a", filename: "Lost_5-short.wav" }],
  }),
  false,
  "Mac jobs folder is local",
);

const leftover = {
  thisComputer: false,
  jobs: [
    { id: "job_a", filename: "c-major-120bpm.wav" },
    { id: "job_b", filename: "agent-mix.wav" },
  ],
};
assertEqual(
  visiblePastJobs(leftover, "http://127.0.0.1:5173", { thisComputer: false }).length,
  0,
  "cloud API never lists Past analyses on localhost",
);
assertEqual(
  visiblePastJobs(
    {
      thisComputer: true,
      jobs: [{ id: "job_a", filename: "Lost_5-short.wav" }],
    },
    "https://preview.cursor.com",
    { thisComputer: true },
  ).length,
  0,
  "preview origin never lists Past analyses",
);
{
  const listed = visiblePastJobs(
    {
      thisComputer: true,
      jobs: [{ id: "job_a", filename: "Lost_5-short.wav" }],
    },
    "http://127.0.0.1:5174",
    { thisComputer: true },
  );
  assertEqual(listed.length, 1, "Mac Vite 5174 lists one job");
  assertEqual(listed[0]?.id, "job_a", "Mac Vite 5174 lists this computer's jobs");
}
{
  const listed = visiblePastJobs(
    {
      thisComputer: true,
      jobs: [{ id: "job_a", filename: "Lost_5-short.wav" }],
    },
    "http://127.0.0.1:5173",
    { thisComputer: true },
  );
  assertEqual(listed.length, 1, "Mac localhost lists one job");
  assertEqual(listed[0]?.id, "job_a", "Mac localhost lists this computer's jobs");
}
{
  const listed = visiblePastJobs(
    {
      thisComputer: true,
      dataPath: "/Users/gary/Songist-Data/jobs",
      jobs: [{ id: "job_a", filename: "Lost_5-short.wav" }],
    },
    "http://192.168.1.140:5173",
    { thisComputer: true },
  );
  assertEqual(listed.length, 1, "Mac LAN Vite lists Past after restart");
  assertEqual(listed[0]?.filename, "Lost_5-short.wav", "LAN Past keeps the real mix");
}
{
  const listed = visiblePastJobs(
    {
      thisComputer: true,
      dataPath: "/Users/g11baldwin/Songist-Data/jobs",
      jobs: [
        { id: "job_bar", filename: "Bartender_120-8_5.wav" },
        { id: "job_rain", filename: "CatchALittleRain.wav" },
      ],
    },
    "http://127.0.0.1:5173",
    null,
  );
  assertEqual(listed.length, 2, "loopback Past lists GET /jobs while health is still loading");
  assertEqual(listed[0]?.filename, "Bartender_120-8_5.wav", "loopback keeps the Mac dataPath jobs");
}
{
  const listed = visiblePastJobs(
    {
      thisComputer: true,
      dataPath: "/Users/g11baldwin/Songist-Data/jobs",
      jobs: [{ id: "job_bar", filename: "Bartender_120-8_5.wav" }],
    },
    "http://127.0.0.1:5173",
    { thisComputer: false },
  );
  assertEqual(listed.length, 1, "health.thisComputer false must not hide a thisComputer /jobs payload");
}
assertEqual(
  remoteUiMessage("http://192.168.1.140:5173", { thisComputer: true }),
  null,
  "LAN Vite on this computer has no Try Live hint",
);
assertEqual(
  remoteUiMessage("http://192.168.1.140:52379", { thisComputer: true }),
  REMOTE_UI_MESSAGE,
  "LAN Cursor port still tells Gary to use Vite 5174",
);
{
  const listed = visiblePastJobs(
    {
      thisComputer: true,
      jobs: [
        { id: "job_other", filename: "other.wav" },
        { id: "job_verse", filename: "verse-take.wav" },
        { id: "job_chorus", filename: "chorus-ref.wav" },
        { id: "job_demo", filename: "demo-mix.wav" },
        { id: "job_real", filename: "Lost_5-short.wav" },
      ],
    },
    "http://127.0.0.1:5173",
    { thisComputer: true },
  );
  assertEqual(listed.length, 1, "demo Past names are not listed");
  assertEqual(listed[0]?.filename, "Lost_5-short.wav", "Lost_5-short stays in Past");
}
assertEqual(
  visiblePastJobs(null, "http://127.0.0.1:5173", { thisComputer: true }).length,
  0,
  "no placeholder rows while the library is empty",
);

{
  const macSeven = {
    thisComputer: true,
    dataPath: "/Users/g11baldwin/Songist-Data/jobs",
    jobs: [
      { id: "job_1", filename: "Bartender_120-8_5.wav", status: "complete" },
      { id: "job_2", filename: "CatchALittleRain.wav", status: "complete" },
      { id: "job_3", filename: "SweetCharity.wav", status: "complete" },
      { id: "job_4", filename: "08 - Peg.mp3", status: "complete" },
      { id: "job_5", filename: "pleasetellme.wav", status: "complete" },
      { id: "job_6", filename: "I'llTryJesus.wav", status: "complete" },
      { id: "job_7", filename: "CowboysHymn.wav", status: "complete" },
    ],
  };
  assertEqual(
    uniquePastJobs(macSeven, "http://127.0.0.1:5173", { thisComputer: true }).length,
    7,
    "Vite :5173 lists all seven Mac jobs",
  );
  assertEqual(
    uniquePastJobs(
      { ...macSeven, thisComputer: false },
      "http://127.0.0.1:5173",
      { thisComputer: false },
    ).length,
    7,
    "Mac dataPath jobs still list on :5173 if thisComputer is false",
  );
}

assertEqual(
  libraryPathLabel("/agent/repos/songist/services/analyze/data/jobs"),
  LOCAL_JOBS_DIR,
  "cloud jobs path never shown",
);
assertEqual(
  libraryPathLabel("/Users/gary/songist/services/analyze/data/jobs"),
  "~/songist/services/analyze/data/jobs",
  "Mac jobs path is local",
);
assertEqual(libraryPathLabel(""), LOCAL_JOBS_DIR, "empty Past copy is Songist-Data not checkout");
assertEqual(
  libraryPathLabel("/Users/g11baldwin/Songist-Data/jobs"),
  "~/Songist-Data/jobs",
  "Mac stable jobs dir",
);
assertEqual(LOCAL_JOBS_DIR, "~/Songist-Data/jobs", "empty-state default");
if (PAST_EMPTY_COPY.includes("services/analyze/data/jobs")) {
  throw new Error("empty Past copy must not name the old checkout jobs dir");
}
if (!PAST_EMPTY_COPY.includes("~/Songist-Data/jobs")) {
  throw new Error("empty Past copy must name ~/Songist-Data/jobs");
}
if (PAST_EMPTY_COPY.includes("5173") || PAST_EMPTY_COPY.includes("5174")) {
  throw new Error("empty Past copy must not send Gary off the Vite tab he is on");
}

console.log("inboxSelect tests ok");
