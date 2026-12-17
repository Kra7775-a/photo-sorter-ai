export const SHARE_CACHE = "photo-sorter-share-inbox";

const KEY_BASE = "https://share.invalid/photo-sorter/";
const MANIFEST_KEY = `${KEY_BASE}manifest.json`;
const NAME_HEADER = "x-share-name";
const TYPE_HEADER = "x-share-type";

type Manifest = { keys: string[] };

/** Store shared files in Cache Storage for the app to consume on `/app?share=1`. */
export async function writeSharedFiles(files: readonly File[]): Promise<void> {
  const cache = await caches.open(SHARE_CACHE);
  const keys: string[] = [];

  for (const [index, file] of files.entries()) {
    const key = `${KEY_BASE}files/${index}`;
    const headers = new Headers({ [TYPE_HEADER]: file.type });
    // Header values must be ASCII, so encode names before storing them.
    headers.set(NAME_HEADER, encodeURIComponent(file.name));
    await cache.put(key, new Response(file, { headers }));
    keys.push(key);
  }

  await cache.put(
    MANIFEST_KEY,
    new Response(JSON.stringify({ keys } satisfies Manifest), {
      headers: { "content-type": "application/json" },
    }),
  );
}

/** Rebuild `File` objects from the inbox; an empty inbox yields an empty list. */
export async function readSharedFiles(): Promise<File[]> {
  const cache = await caches.open(SHARE_CACHE);
  const manifestEntry = await cache.match(MANIFEST_KEY);
  if (!manifestEntry) {
    return [];
  }

  const manifest = (await manifestEntry.json()) as Manifest;
  const files: File[] = [];
  for (const key of manifest.keys) {
    const entry = await cache.match(key);
    if (!entry) {
      continue;
    }
    const name = decodeName(entry.headers.get(NAME_HEADER));
    const type = entry.headers.get(TYPE_HEADER) ?? "";
    files.push(new File([await entry.blob()], name, { type }));
  }
  return files;
}

/** Remove file entries and their manifest after consumption. */
export async function clearSharedFiles(): Promise<void> {
  await caches.delete(SHARE_CACHE);
}

function decodeName(value: string | null): string {
  if (!value) {
    return "photo";
  }
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
