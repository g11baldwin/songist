import {
  analyzeFetchUrls,
  analyzePath,
  audioUrl,
  deleteJobRequest,
  loadJobsPayload,
  looksLikeHtml,
  mergeJobLibraries,
  normalizeJobsPayload,
  originIsLoopback,
  pickJobsPayload,
  shouldProxyJobs,
  stemPlaySrc,
  stemUrl,
  STEM_AUDIO_CROSS_ORIGIN,
} from "./jobsPayload.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (JSON.stringify(got) !== JSON.stringify(expected)) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

const payload = normalizeJobsPayload({
  thisComputer: true,
  dataPath: "/Users/g11baldwin/Songist-Data/jobs",
  jobs: [
    { id: "job_new", filename: "second.wav", status: "complete", createdAt: "2026-12-17T00:00:00Z" },
    { id: "job_old", filename: "first.wav", status: "complete", createdAt: "2026-12-16T00:00:00Z" },
  ],
});
assertEqual(payload.thisComputer, true, "thisComputer");
assertEqual(payload.jobs.length, 2, "keeps both uploads");
assertEqual(payload.jobs[0]?.filename, "second.wav", "newest first stays");

const macWithoutFlag = normalizeJobsPayload({
  dataPath: "/Users/g11baldwin/Songist-Data/jobs",
  jobs: [{ id: "job_a", filename: "Bartender_120-8_5.wav", status: "complete" }],
});
assertEqual(macWithoutFlag.thisComputer, true, "Mac dataPath counts as this computer");

const html = normalizeJobsPayload("<!doctype html>");
assertEqual(html.jobs.length, 0, "HTML is not a jobs list");

assertEqual(looksLikeHtml("<!doctype html><html><body>Vite</body></html>"), true, "SPA HTML");
assertEqual(looksLikeHtml('{"jobs":[]}'), false, "jobs JSON is not HTML");

const macJobs = {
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
  (pickJobsPayload(["<!doctype html>", macJobs]) as { jobs: unknown[] }).jobs.length,
  7,
  "HTML candidate loses to Mac /jobs",
);
assertEqual(
  pickJobsPayload([{ detail: "Not Found" }, macJobs]),
  macJobs,
  "404 JSON loses to Mac /jobs",
);

const htmlResponse = new Response("<!doctype html><html><body>Vite</body></html>", {
  status: 200,
  headers: { "content-type": "text/html" },
});
const jsonResponse = new Response(JSON.stringify(macJobs), {
  status: 200,
  headers: { "content-type": "application/json" },
});
const loadedUrls: string[] = [];
const loaded = await loadJobsPayload(async (url) => {
  loadedUrls.push(String(url).split("?")[0]);
  if (String(url).includes("127.0.0.1:8000")) return jsonResponse.clone();
  throw new Error("should not GET /api/jobs when uvicorn JSON works");
});
assertEqual(loaded.jobs.length, 7, "loadJobsPayload uses uvicorn when /api/jobs is HTML");
assertEqual(loaded.jobs[0]?.filename, "Bartender_120-8_5.wav", "keeps the Mac filenames");
assertEqual(
  loadedUrls.some((url) => url === "/api/jobs" || url.endsWith("/api/jobs")),
  false,
  "does not GET /api/jobs when 127.0.0.1:8000 already returned JSON",
);

const lan = await loadJobsPayload(async (url) => {
  if (String(url).includes("127.0.0.1:8000")) throw new Error("uvicorn unreachable from this tab");
  return jsonResponse.clone();
});
assertEqual(lan.jobs.length, 7, "falls back to /api/jobs when uvicorn is unreachable");

const gateway = new Response(JSON.stringify({ detail: "Analyze API is not reachable at 127.0.0.1:8000" }), {
  status: 502,
  headers: { "content-type": "application/json" },
});
let apiCalls = 0;
try {
  await loadJobsPayload(
    async (url) => {
      if (String(url).includes("127.0.0.1:8000")) return htmlResponse.clone();
      apiCalls += 1;
      return gateway.clone();
    },
    { attempts: 3, sleep: async () => undefined, delayMs: 0 },
  );
  throw new Error("expected 502 /api/jobs to throw");
} catch (err) {
  if (!(err instanceof Error) || !err.message.includes("not return JSON")) {
    throw err;
  }
}
assertEqual(apiCalls, 1, "502 /api/jobs is not retried");

assertEqual(originIsLoopback("http://localhost:5174"), true, "localhost is loopback");
assertEqual(originIsLoopback("http://127.0.0.1:5174"), true, "127.0.0.1 is loopback");
assertEqual(originIsLoopback("http://[::1]:5174"), true, "::1 is loopback");
assertEqual(originIsLoopback("http://192.168.1.140:5174"), false, "LAN is not loopback");
assertEqual(shouldProxyJobs("http://localhost:5174"), false, "localhost never proxies /api/jobs");
assertEqual(shouldProxyJobs("http://192.168.1.140:5174"), true, "LAN may use Vite /api");
assertEqual(
  audioUrl("job_1dcd60240cc8", "http://localhost:5174"),
  "http://127.0.0.1:8000/jobs/job_1dcd60240cc8/audio",
  "localhost mix audio hits IPv4 8000, not /api",
);
assertEqual(audioUrl("job_1", "http://192.168.1.140:5174"), "/api/jobs/job_1/audio", "LAN mix audio uses /api");
assertEqual(
  stemUrl("job_28c4da863f62", "drums", "http://localhost:5174"),
  "http://127.0.0.1:8000/jobs/job_28c4da863f62/stems/drums.wav",
  "localhost stem WAV hits IPv4 8000, not leftover /api",
);
assertEqual(
  stemUrl("job_1", "vocals", "http://192.168.1.140:5174"),
  "/api/jobs/job_1/stems/vocals.wav",
  "LAN stem WAV uses /api",
);
assertEqual(
  analyzePath("/jobs/job_9d0615c48a69", "http://localhost:5174"),
  "http://127.0.0.1:8000/jobs/job_9d0615c48a69",
  "localhost Past Remove hits IPv4 8000, not leftover Vite DELETE /api",
);
assertEqual(
  analyzePath("/jobs/job_1", "http://192.168.1.140:5174"),
  "/api/jobs/job_1",
  "LAN Past Remove uses /api",
);
assertEqual(
  analyzeFetchUrls("/jobs/job_28c4da863f62", "http://localhost:5174"),
  ["http://127.0.0.1:8000/jobs/job_28c4da863f62"],
  "loopback Past DELETE never tries leftover Vite /api on 5174",
);
assertEqual(
  analyzeFetchUrls("/jobs/job_1", "http://127.0.0.1:5174")[0]?.includes(":5174"),
  false,
  "loopback fetch URL is 8000, not 5174",
);
assertEqual(
  analyzeFetchUrls("/jobs/job_1", "http://192.168.1.140:5174"),
  ["http://127.0.0.1:8000/jobs/job_1", "/api/jobs/job_1"],
  "LAN may fall back to /api after 8000",
);
assertEqual(
  stemPlaySrc("job_wavplay", "drums", "labels", "http://localhost:5174"),
  stemPlaySrc("job_wavplay", "drums", "staff", "http://localhost:5174"),
  "Staff vs Note labels is display-only — same stem WAV src",
);
assertEqual(
  stemPlaySrc("job_wavplay", "drums", "staff", "http://localhost:5174"),
  "http://127.0.0.1:8000/jobs/job_wavplay/stems/drums.wav",
  "stem Play hits 8000 WAV, not leftover /api",
);
assertEqual(STEM_AUDIO_CROSS_ORIGIN, undefined, "stem <audio> does not set crossOrigin");
const pastDelete = deleteJobRequest("job_28c4da863f62", "http://localhost:5174");
assertEqual(pastDelete.method, "DELETE", "Past Remove is DELETE");
assertEqual(
  pastDelete.urls.join(","),
  "http://127.0.0.1:8000/jobs/job_28c4da863f62",
  "loopback Past DELETE hits 8000 only",
);
assertEqual(
  pastDelete.urls.some((url) => url.includes(":5174") || url.startsWith("/api")),
  false,
  "loopback Past DELETE does not hit leftover Vite /api on 5174",
);

const loopbackUrls: string[] = [];
try {
  await loadJobsPayload(
    async (url) => {
      loopbackUrls.push(String(url).split("?")[0]);
      throw new Error("uvicorn fetch failed");
    },
    { attempts: 3, sleep: async () => undefined, delayMs: 0, origin: "http://localhost:5174" },
  );
  throw new Error("expected localhost poll to throw without /api/jobs");
} catch (err) {
  if (!(err instanceof Error) || !err.message.includes("not return JSON")) {
    throw err;
  }
}
assertEqual(
  loopbackUrls.some((url) => url.includes("127.0.0.1:8000")),
  true,
  "localhost poll still hits 127.0.0.1:8000",
);
assertEqual(
  loopbackUrls.some((url) => url === "/api/jobs" || url.endsWith("/api/jobs")),
  false,
  "localhost poll never GET /api/jobs even if 8000 fetch fails",
);

const ipv6Urls: string[] = [];
try {
  await loadJobsPayload(
    async (url) => {
      ipv6Urls.push(String(url).split("?")[0]);
      return htmlResponse.clone();
    },
    { attempts: 2, sleep: async () => undefined, delayMs: 0, origin: "http://[::1]:5174" },
  );
  throw new Error("expected ::1 poll to throw without /api/jobs");
} catch (err) {
  if (!(err instanceof Error) || !err.message.includes("not return JSON")) {
    throw err;
  }
}
assertEqual(
  ipv6Urls.some((url) => url === "/api/jobs" || url.endsWith("/api/jobs")),
  false,
  "IPv6 localhost never GET /api/jobs",
);

try {
  await loadJobsPayload(async () => htmlResponse.clone(), { attempts: 2, sleep: async () => undefined });
  throw new Error("expected HTML-only fetch to throw");
} catch (err) {
  if (!(err instanceof Error) || !err.message.includes("not return JSON")) {
    throw err;
  }
}

let fetchCalls = 0;
const retried = await loadJobsPayload(
  async () => {
    fetchCalls += 1;
    if (fetchCalls <= 2) return htmlResponse.clone();
    return jsonResponse.clone();
  },
  { sleep: async () => undefined, delayMs: 0 },
);
assertEqual(retried.jobs.length, 7, "retries after Vite HTML until /jobs JSON arrives");
assertEqual(fetchCalls > 2, true, "more than one GET /jobs attempt");

const firstOnly = {
  thisComputer: true,
  dataPath: "/Users/g11baldwin/Songist-Data/jobs",
  jobs: [{ id: "job_old", filename: "first.wav", status: "complete" as const }],
};
const secondOnly = {
  thisComputer: true,
  dataPath: "/Users/g11baldwin/Songist-Data/jobs",
  jobs: [{ id: "job_new", filename: "second.wav", status: "complete" as const }],
};
const merged = mergeJobLibraries(firstOnly, secondOnly);
assertEqual(merged.jobs.length, 2, "merge keeps both uploads");
assertEqual(
  merged.jobs.map((row) => row.filename),
  ["second.wav", "first.wav"],
  "newest fetch first, earlier upload stays",
);
assertEqual(
  mergeJobLibraries(firstOnly, { thisComputer: true, dataPath: firstOnly.dataPath, jobs: [] }).jobs.length,
  1,
  "empty HTML/jobs body does not wipe an upload",
);
assertEqual(
  mergeJobLibraries(firstOnly, { thisComputer: true, dataPath: firstOnly.dataPath, jobs: [] }, "replace").jobs
    .length,
  0,
  "replace mode is for Remove",
);

console.log("jobsPayload tests ok");
