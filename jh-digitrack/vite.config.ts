import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import proxyOptions from "./proxyOptions";
import tailwindcss from "@tailwindcss/vite";

// https://vitejs.dev/config/
export default defineConfig({
  base: "/jh-digitrack/",
  plugins: [react(), tailwindcss()],
  server: {
    port: 8080,
    host: "0.0.0.0",
    proxy: proxyOptions,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    outDir: "../jh_digitrack/public/jh-digitrack",
    emptyOutDir: true,
    target: "es2015",
    rollupOptions: {
      output: {
        // Many nginx servers send .mjs as a download, and browsers then refuse to run the PDF viewer's worker.
        assetFileNames: ({ name }) => (name?.endsWith(".mjs") ? "assets/[name]-[hash].js" : "assets/[name]-[hash][extname]"),
      },
    },
  },
});
