import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";

type ProxyRes = { headersSent?: boolean; writeHead?: (code: number, headers: Record<string, string>) => void; end?: (body: string) => void };

const analyzeProxy: Record<string, ProxyOptions> = {
  "/api": {
    target: "http://127.0.0.1:8000",
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/api/, ""),
    configure(proxy) {
      proxy.on("error", (_err, _req, res) => {
        const socket = res as ProxyRes;
        if (typeof socket.writeHead === "function" && !socket.headersSent) {
          socket.writeHead(502, { "Content-Type": "application/json" });
          socket.end?.(JSON.stringify({ detail: "Analyze API is not reachable at 127.0.0.1:8000" }));
        }
      });
    },
  },
};

export default defineConfig({
  plugins: [react()],
  server: {
    // 5174: Cursor/Try Live often already owns 5173 on Gary's Mac.
    host: true,
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    headers: {
      "Cache-Control": "no-store",
    },
    proxy: analyzeProxy,
  },
  preview: {
    host: "127.0.0.1",
    port: 5174,
    proxy: analyzeProxy,
  },
});
