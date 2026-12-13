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
        name: "Aquifer",
        short_name: "Aquifer",
        theme_color: "#000000",
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 8000000,
        globPatterns: [
          "**/*.{js,css,html,json,webp,woff2,svg,gz,mjs}",
          "datasets/*.{csv,md,txt}",
        ],
      },
    }),
  ],
});
