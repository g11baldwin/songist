import dns from "node:dns";
import http from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { filterAnalyzeProxyHeaders } from "./src/analyzeProxyHeaders";

dns.setDefaultResultOrder("ipv4first");

/** uvicorn in run-api.sh binds --host 127.0.0.1 (IPv4 only), not ::1. */
const ANALYZE_HOST = "127.0.0.1";
const ANALYZE_PORT = 8000;
const BOOT_ID = String(Date.now());
const IPV4_AGENT = new http.Agent({ family: 4, keepAlive: true });

type ConnectNext = (err?: unknown) => void;

/**
 * Proxy /api → http://127.0.0.1:8000 with family 4.
 *
 * Chrome opens http://localhost:5174 (often ::1). Vite `--host` is dual-stack.
 * node-http-proxy can then try the analyze target on IPv6; uvicorn is IPv4-only,
 * so GET /api/jobs becomes 502 even while curl http://127.0.0.1:8000/jobs is ok.
 */
function analyzeIpv4Proxy(): Plugin {
  function handle(req: IncomingMessage, res: ServerResponse, next: ConnectNext) {
    const incoming = req.url ?? "";
    if (!incoming.startsWith("/api")) {
      next();
      return;
    }
    const path = incoming.replace(/^\/api/, "") || "/";
    const headers: http.OutgoingHttpHeaders = {
      ...filterAnalyzeProxyHeaders(req.headers),
      host: `${ANALYZE_HOST}:${ANALYZE_PORT}`,
    };
    const proxyReq = http.request(
      {
        agent: IPV4_AGENT,
        hostname: ANALYZE_HOST,
        port: ANALYZE_PORT,
        family: 4,
        lookup: (_host, _opts, cb) => {
          cb(null, ANALYZE_HOST, 4);
        },
        method: req.method,
        path,
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, filterAnalyzeProxyHeaders(proxyRes.headers));
        proxyRes.pipe(res);
      },
    );
    proxyReq.on("error", () => {
      if (res.writableEnded || res.headersSent) return;
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ detail: `Analyze API is not reachable at ${ANALYZE_HOST}:${ANALYZE_PORT}` }),
      );
    });
    req.on("aborted", () => {
      proxyReq.destroy();
    });
    req.pipe(proxyReq);
  }

  return {
    name: "songist-analyze-ipv4-proxy",
    configureServer(server) {
      server.middlewares.use(handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle);
    },
  };
}

/** New Vite boot → new module URL so Chrome cannot keep a stale jobsPayload. */
function htmlCacheBust(): Plugin {
  return {
    name: "songist-html-cache-bust",
    transformIndexHtml(html) {
      return html.replace("/src/main.tsx?v=direct-8000", `/src/main.tsx?v=direct-8000-${BOOT_ID}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), htmlCacheBust(), analyzeIpv4Proxy()],
  server: {
    // 5174: Cursor/Try Live often already owns 5173 on Gary's Mac.
    host: true,
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
      Pragma: "no-cache",
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 5174,
  },
});
