import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // Bind IPv6 so Chromium's localhost (::1 first) does not ERR_CONNECTION_REFUSED (-102).
    host: "::",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      "/api": {
        // Local uvicorn only. Never a cloud VM — the Mac UI must not fetch an ubuntu inbox.
        target: "http://127.0.0.1:8000",
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
