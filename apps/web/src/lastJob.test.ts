import { JobNotFoundError, isMissingJobError, jobIdFromSearch } from "./lastJob.ts";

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
assertEqual(isMissingJobError(new Error("Job not found")), false, "plain error");
assertEqual(isMissingJobError("Job not found"), false, "string");
