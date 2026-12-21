/** zip.js is only needed when a ZIP is picked, so keep it out of the initial bundle. */
async function importZip() {
  return import("@zip.js/zip.js/lib/zip-core-native.js");
}

export type ZipApi = Awaited<ReturnType<typeof importZip>>;

/**
 * Caches the module promise. A failed chunk request is forgotten so the next
 * click on a ZIP retries instead of reusing the same rejection forever.
 */
export function createZipLoader(load: () => Promise<ZipApi> = importZip): () => Promise<ZipApi> {
  let cached: Promise<ZipApi> | null = null;

  return () => {
    cached ??= load().catch((error: unknown) => {
      cached = null;
      throw error;
    });

    return cached;
  };
}

export const loadZip = createZipLoader();
