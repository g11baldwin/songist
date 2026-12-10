import { graphView, toggleGraphStem } from "./stemGraph.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

assertEqual(graphView([], [], false).mode, "mix", "stems not ready");
assertEqual(graphView(["vocals", "drums"], [], true).mode, "stack", "graph stack");
assertEqual(graphView([], ["vocals", "bass"], true).stems.join(","), "vocals,bass", "playback stack drives graph");
assertEqual(graphView([], "vocals", true).mode, "single", "legacy single listenStem");
assertEqual(graphView(["other"], ["vocals"], true).stems.join(","), "vocals", "follow play beats one graph chip");
assertEqual(toggleGraphStem(["vocals"], "drums").join(","), "vocals,drums", "add");
assertEqual(toggleGraphStem(["vocals", "drums"], "vocals").join(","), "drums", "remove");

console.log("stemGraph tests ok");
