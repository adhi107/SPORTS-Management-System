import { defineConfig } from "vite";

export default defineConfig({
  publicDir: "../web/public",
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
