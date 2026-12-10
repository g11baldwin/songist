import {
  bounceFilename,
  clampLrBalance,
  clampWidthGain,
  formatLrBalance,
  formatWidthGain,
  predictedLrBalance,
  predictedWidth,
} from "./mixBounce.ts";

function assertEqual<T>(got: T, expected: T, label: string): void {
  if (got !== expected) {
    throw new Error(`${label}: got ${JSON.stringify(got)} expected ${JSON.stringify(expected)}`);
  }
}

function assertClose(got: number, expected: number, label: string, eps = 1e-6): void {
  if (Math.abs(got - expected) > eps) {
    throw new Error(`${label}: got ${got} expected ${expected}`);
  }
}

assertEqual(clampWidthGain(-1), 0, "width floor");
assertEqual(clampWidthGain(9), 2, "width ceiling is 2× in the UI");
assertEqual(clampLrBalance(-2), -1, "lr floor");
assertEqual(clampLrBalance(2), 1, "lr ceiling");

assertClose(predictedWidth(0.022, 1), 0.022, "unity width", 1e-6);
assertEqual(predictedWidth(0.2, 0) < 1e-9, true, "zero gain is mono");
assertEqual(predictedWidth(0.1, 2) > 0.1, true, "double side raises width");

assertClose(predictedLrBalance(0, 0), 0, "unity balance");
assertClose(predictedLrBalance(0, -1), -1, "full lean left");
assertClose(predictedLrBalance(0, 1), 1, "full lean right");
assertEqual(predictedLrBalance(0.03, -0.4) < 0, true, "left lean from a centered mix");

assertEqual(formatWidthGain(1), "As uploaded", "unity copy");
assertEqual(formatWidthGain(0), "Mono fold", "mono copy");
assertEqual(formatLrBalance(0), "As uploaded", "even copy");
assertEqual(bounceFilename("Lost_5-short.wav", 1, 0), "Lost_5-short-bounce-w1p00-lrp0p00.wav", "name");

console.log("mixBounce.test.ts ok");
