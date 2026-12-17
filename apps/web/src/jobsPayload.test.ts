import { normalizeJobsPayload } from "./jobsPayload.ts";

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

console.log("jobsPayload tests ok");
