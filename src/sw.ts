/// <reference lib="webworker" />

import { precacheAndRoute } from "workbox-precaching";
import type { PrecacheEntry } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";

import { writeSharedFiles } from "./lib/app/share";

// Workbox injects the precache manifest into this global during the build.
// oxlint-disable-next-line no-underscore-dangle
declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: PrecacheEntry[] };

// oxlint-disable-next-line no-underscore-dangle
precacheAndRoute(self.__WB_MANIFEST);

registerRoute(/\.wasm$/, new CacheFirst({ cacheName: "ort-wasm" }));
// Face models are too large to precache; keep them for offline detection after first use.
registerRoute(/\/models\/human\//, new CacheFirst({ cacheName: "human-models" }));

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
