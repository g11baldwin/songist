import { readdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const names = readdirSync(dir).filter((name) => !name.startsWith("."));
const seen = new Map<string, string>();
for (const name of names) {
  const key = name.toLowerCase();
  const other = seen.get(key);
  if (other) throw new Error(`case collision: ${other} vs ${name}`);
  seen.set(key, name);
}
console.log("fileCase.test.ts ok");
