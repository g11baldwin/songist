import {
  JobNotFoundError,
  isMissingJobError,
  jobIdFromSearch,
  jobIdOnThisMachine,
  pickRestoreJobId,
  shouldDropStaleRestore,
} from "./lastJob.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(jobIdFromSearch(""), null, "empty search");
assertEqual(jobIdFromSearch("?foo=1"), null, "unrelated query");
assertEqual(jobIdFromSearch("?job=job_abc"), "job_abc", "query with job");
assertEqual(jobIdFromSearch("job=job_abc"), "job_abc", "search without question mark");
assertEqual(jobIdFromSearch("?job=%20"), null, "whitespace-only job");
assertEqual(jobIdFromSearch("?job=job_abc&x=1"), "job_abc", "job among other params");

assertEqual(isMissingJobError(new JobNotFoundError("job_x")), true, "typed 404");
assertEqual(isMissingJobError({ status: 404 }), true, "status 404 object");
assertEqual(isMissingJobError(new Error("Job not found")), false, "plain error");
assertEqual(isMissingJobError("Job not found"), false, "string");

assertEqual(jobIdOnThisMachine("job_a", [{ id: "job_a" }, { id: "job_b" }]), true, "listed");
assertEqual(jobIdOnThisMachine("job_e27139819fd3", [{ id: "job_other" }]), false, "stale id");
assertEqual(jobIdOnThisMachine("job_a", []), false, "empty library");
assertEqual(jobIdOnThisMachine("job_a", null), false, "unknown library");

assertEqual(shouldDropStaleRestore("job_e27139819fd3", []), true, "empty disk after checkout");
assertEqual(shouldDropStaleRestore("job_e27139819fd3", [{ id: "job_other" }]), true, "other jobs only");
assertEqual(shouldDropStaleRestore("job_e27139819fd3", [{ id: "job_e27139819fd3" }]), false, "still on disk");
assertEqual(shouldDropStaleRestore("job_e27139819fd3", null), false, "list failed — try GET");

assertEqual(
  pickRestoreJobId("job_old", [
    { id: "job_bar" },
    { id: "job_rain" },
  ]),
  "job_bar",
  "stale lastJob opens newest Past row instead of toasting",
);
assertEqual(
  pickRestoreJobId("job_rain", [{ id: "job_bar" }, { id: "job_rain" }]),
  "job_rain",
  "listed lastJob stays",
);
assertEqual(pickRestoreJobId("job_old", []), "job_old", "empty list still tries GET");
assertEqual(pickRestoreJobId("job_old", null), "job_old", "unknown list still tries GET");

console.log("lastJob tests ok");
