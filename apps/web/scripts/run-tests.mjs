import { readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const files = (await readdir(srcDir)).filter((name) => name.endsWith(".test.ts")).sort();

if (!files.length) {
  console.error("no src/*.test.ts files");
  process.exit(1);
}

let failed = 0;
for (const file of files) {
  console.log(`# ${file}`);
  const filePath = path.join(srcDir, file);
  const code = await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", filePath],
      { stdio: "inherit" },
    );
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (code !== 0) failed = 1;
}

process.exit(failed);
