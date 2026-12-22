/// <reference lib="webworker" />

import { createHandlerBoundToURL, precacheAndRoute } from "workbox-precaching";
import type { PrecacheEntry } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";

import { writeSharedFiles } from "./lib/app/share";

// Workbox injects the precache manifest into this global during the build.
// oxlint-disable-next-line no-underscore-dangle
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: PrecacheEntry[] };

// oxlint-disable-next-line no-underscore-dangle
precacheAndRoute(self.__WB_MANIFEST);
// SPA routes such as /app and /library are not precached URLs: answer every
// navigation from the cached index.html so deep links work offline.
registerRoute(new NavigationRoute(createHandlerBoundToURL("/index.html")));

registerRoute(/\.wasm$/, new CacheFirst({ cacheName: "ort-wasm" }));
// Face models are too large to precache; keep them for offline detection after first use.
registerRoute(/\/models\/human\//, new CacheFirst({ cacheName: "human-models" }));
// MobileCLIP weights come from Hugging Face. The HTTP cache alone is evictable, so
// keep them in Cache Storage: after the first load the sorter works offline.
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    (url.hostname.endsWith("huggingface.co") || url.hostname.endsWith("hf.co")),
  new CacheFirst({ cacheName: "mobileclip-models" }),
);

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || url.pathname !== "/share") {
    return;
  }

  event.respondWith(
    (async () => {
      const form = await event.request.formData();
      const photos = form.getAll("photos").filter((value): value is File => value instanceof File);
      await writeSharedFiles(photos);
      return Response.redirect("/app?share=1", 303);
    })(),
  );
});
