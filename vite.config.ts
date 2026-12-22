import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { withPwa } from "@vite-pwa/sveltekit";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    // @vite-pwa/sveltekit 2.x bundles sveltekit() in withPwa(); SvelteKitPWA()
    // is no longer exported by this version. SvelteKit 3 takes its config here
    // because svelte.config.js is no longer supported.
    withPwa(
      {
        preprocess: vitePreprocess(),
        compilerOptions: { runes: true },
        adapter: adapter({ pages: "dist", assets: "dist", fallback: "index.html" }),
      },
      {
        registerType: "autoUpdate",
        injectRegister: null,
        // @vite-pwa/sveltekit 2.x compiles TypeScript service workers through
        // buildSW; injectManifest rejects a .ts swSrc, and `filename` is the
        // emitted SW name there (the source path lives in buildSW.swSrc).
        strategies: "buildSW",
        srcDir: "src",
        filename: "sw.js",
        buildSW: {
          swSrc: "src/sw.ts",
          globStrict: false,
          globPatterns: ["client/**/*"],
          // The ORT wasm and the Human face models are runtime-cached: they are
          // large and only needed when the matching feature is used.
          globIgnores: ["**/*.wasm", "**/models/human/**"],
        },
        manifest: {
          name: "AI Photo Sorter",
          short_name: "PhotoAI",
          description: "Local browser-based AI photo organizer",
          theme_color: "#191816",
          background_color: "#191816",
          display: "standalone",
          start_url: "/",
          scope: "/",
          id: "/",
          share_target: {
            action: "/share",
            method: "POST",
            enctype: "multipart/form-data",
            // The installed plugin types omit the standard share_target.files field.
            // @ts-expect-error share_target.files is valid per the Web Share Target spec.
            files: [
              {
                name: "photos",
                accept: ["image/*", ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".tiff"],
              },
            ],
          },
          icons: [
            { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
            {
              src: "pwa-maskable-512x512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        maximumFileSizeToCacheInBytes: 25 * 1024 * 1024,
        kit: { spa: true, adapterFallback: "index.html" },
      },
    ),
  ],
  worker: {
    format: "es",
  },
  server: {
    open: false,
    port: 3000,
    strictPort: true,
    proxy: {
      // `bun run dev:all` serves the API on 3001; keep the browser on one origin.
      "/api": "http://localhost:3001",
    },
  },
});
