import { defineConfig } from "vite";

export default defineConfig({
  // Relative paths so the build works from any host path (itch.io, GitHub Pages, Capacitor).
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
  test: { environment: "node" },
});
