import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Web 版 Vite 配置：dev 时 /api 代理到 Express（默认 3000），生产由 Express 托管 dist
export default defineConfig({
  plugins: [react()],
  base: "/",
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://localhost:${process.env.PORT ?? 3000}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    target: "es2020",
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          echarts: ["echarts"],
          katex: ["katex", "react-katex"],
          mui: ["@mui/material", "@mui/icons-material", "@emotion/react", "@emotion/styled"],
        },
      },
    },
  },
  worker: {
    format: "es",
  },
});
