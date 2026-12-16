import { PAST_VISIBLE, clampIndex, indexOfJob, selectedPastId, stepIndex } from "./pastPicker.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(PAST_VISIBLE, 5, "newest five in the scroller");
assertEqual(clampIndex(0, 0), 0, "empty list");
assertEqual(clampIndex(-1, 5), 0, "below first clamps");
assertEqual(clampIndex(9, 5), 4, "past last clamps");
assertEqual(stepIndex(0, 1, 8), 1, "forward");
assertEqual(stepIndex(0, -1, 8), 0, "backward at newest stays");
assertEqual(stepIndex(7, 1, 8), 7, "forward at oldest stays");
assertEqual(indexOfJob([{ id: "a" }, { id: "b" }], "b"), 1, "find selected");
assertEqual(indexOfJob([{ id: "a" }], "missing"), 0, "missing falls to newest");
assertEqual(selectedPastId([{ id: "new" }, { id: "old" }], "old", "new"), "old", "keep the pick");
assertEqual(selectedPastId([{ id: "new" }, { id: "old" }], "gone", "old"), "old", "fall back to the open job");
assertEqual(selectedPastId([{ id: "new" }, { id: "old" }], "gone", "gone"), "new", "else newest");
assertEqual(selectedPastId([], "x", "y"), null, "empty past");

console.log("pastPicker tests ok");
