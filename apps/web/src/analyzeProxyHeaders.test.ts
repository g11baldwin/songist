import { filterAnalyzeProxyHeaders } from "./analyzeProxyHeaders.ts";

function assert(cond: unknown, label: string): void {
  if (!cond) throw new Error(label);
}

const stripped = filterAnalyzeProxyHeaders({
  "Content-Type": "audio/wav",
  "Content-Length": "1411244",
  "Accept-Ranges": "bytes",
  "Access-Control-Allow-Origin": "*",
  "access-control-allow-methods": "GET",
  Connection: "keep-alive",
  "Keep-Alive": "timeout=5",
  Date: "now",
});

assert(stripped["Content-Type"] === "audio/wav", "keeps content type");
assert(stripped["Content-Length"] === "1411244", "keeps content length");
assert(stripped["Accept-Ranges"] === "bytes", "keeps accept-ranges");
assert(stripped["Date"] === "now", "keeps date");
assert(stripped["Access-Control-Allow-Origin"] === undefined, "drops ACAO *");
assert(stripped["access-control-allow-methods"] === undefined, "drops CORS methods");
assert(stripped.Connection === undefined, "drops connection");
assert(stripped["Keep-Alive"] === undefined, "drops keep-alive");

console.log("analyzeProxyHeaders tests ok");
