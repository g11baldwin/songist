import {
  loadJobsPayload,
  looksLikeHtml,
  normalizeJobsPayload,
  pickJobsPayload,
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
const loaded = await loadJobsPayload(async (url) => {
  if (String(url).includes("127.0.0.1:8000")) return jsonResponse.clone();
  return htmlResponse.clone();
});
assertEqual(loaded.jobs.length, 7, "loadJobsPayload uses uvicorn when /api/jobs is HTML");
assertEqual(loaded.jobs[0]?.filename, "Bartender_120-8_5.wav", "keeps the Mac filenames");

try {
  await loadJobsPayload(async () => htmlResponse.clone());
  throw new Error("expected HTML-only fetch to throw");
} catch (err) {
  if (!(err instanceof Error) || !err.message.includes("not return JSON")) {
    throw err;
  }
}

console.log("jobsPayload tests ok");
