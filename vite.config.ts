import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Aquifer — Groundwater Arsenic Fieldwork",
        short_name: "Aquifer",
        description:
          "Offline fieldwork prototype for groundwater arsenic reverification planning, evidence tracking, and printable multilingual field cards.",
        display: "standalone",
        background_color: "#f8f9fa",
        theme_color: "#183e36",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any maskable",
          },
          {
            src: "/mark.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 8000000,
        globPatterns: [
          "**/*.{js,css,html,json,png,webp,woff2,svg,gz,mjs}",
          "datasets/*.{csv,md,txt}",
        ],
      },
    }),
  ],
});
