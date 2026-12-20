const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
]);

/** Same-origin /api media must not inherit FastAPI's `Access-Control-Allow-Origin: *`.
 * Safari then CORS-fetches the WAV and stops after the first range buffer (~8s). */
export function filterAnalyzeProxyHeaders<T extends Record<string, unknown>>(
  headers: T,
): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower.startsWith("access-control-")) continue;
    (out as Record<string, unknown>)[key] = value;
  }
  return out;
}
