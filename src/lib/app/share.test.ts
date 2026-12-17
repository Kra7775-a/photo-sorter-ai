import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { SHARE_CACHE, clearSharedFiles, readSharedFiles, writeSharedFiles } from "./share";

type StoredEntry = { readonly bytes: ArrayBuffer; readonly headers: Headers };

function urlOf(key: RequestInfo | URL): string {
  if (typeof key === "string") {
    return new URL(key).href;
  }
  return key instanceof Request ? key.url : key.href;
}

/** Minimal in-memory stand-in for the browser Cache Storage used by the inbox. */
class MemoryCache {
  readonly entries = new Map<string, StoredEntry>();

  async put(key: RequestInfo | URL, response: Response): Promise<void> {
    this.entries.set(urlOf(key), {
      bytes: await response.arrayBuffer(),
      headers: new Headers(response.headers),
    });
  }

  async match(key: RequestInfo | URL): Promise<Response | undefined> {
    const stored = this.entries.get(urlOf(key));
    return stored ? new Response(stored.bytes, { headers: stored.headers }) : undefined;
  }
}

class MemoryCacheStorage {
  readonly stores = new Map<string, MemoryCache>();

  async open(name: string): Promise<Cache> {
    let store = this.stores.get(name);
    if (!store) {
      store = new MemoryCache();
      this.stores.set(name, store);
    }
    return store as unknown as Cache;
  }

  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }
}

const originalCaches = globalThis.caches;
let inbox: MemoryCacheStorage;

beforeEach(() => {
  inbox = new MemoryCacheStorage();
  globalThis.caches = inbox as unknown as CacheStorage;
});

afterAll(() => {
  globalThis.caches = originalCaches;
});

function storedEntries(): StoredEntry[] {
  return [...(inbox.stores.get(SHARE_CACHE)?.entries.values() ?? [])];
}

function decode(bytes: ArrayBuffer): string {
  return new TextDecoder().decode(bytes);
}

describe("share inbox", () => {
  test("writes file bytes with name/type headers plus a JSON manifest", async () => {
    await writeSharedFiles([new File(["bytes"], "photo.jpg", { type: "image/jpeg" })]);

    const stored = storedEntries();
    expect(stored).toHaveLength(2);

    const fileEntry = stored.find((entry) => entry.headers.get("x-share-type") === "image/jpeg");
    expect(fileEntry).toBeDefined();
    expect(fileEntry?.headers.get("x-share-name")).toBe("photo.jpg");
    expect(decode(fileEntry?.bytes ?? new ArrayBuffer(0))).toBe("bytes");

    const manifestEntry = stored.find(
      (entry) => entry.headers.get("content-type") === "application/json",
    );
    expect(manifestEntry).toBeDefined();
    const manifest = JSON.parse(decode(manifestEntry?.bytes ?? new ArrayBuffer(0))) as {
      keys: string[];
    };
    expect(manifest.keys).toHaveLength(1);
  });

  test("reads files back in order with their original name, type and bytes", async () => {
    await writeSharedFiles([
      new File(["one"], "a.jpg", { type: "image/jpeg" }),
      new File(["two"], "b.png", { type: "image/png" }),
    ]);

    const files = await readSharedFiles();
    expect(files.map((file) => [file.name, file.type])).toEqual([
      ["a.jpg", "image/jpeg"],
      ["b.png", "image/png"],
    ]);
    expect(await files[0].text()).toBe("one");
    expect(await files[1].text()).toBe("two");
  });

  test("round-trips non-ASCII file names", async () => {
    const name = "фото ©.jpg";
    await writeSharedFiles([new File(["data"], name, { type: "image/jpeg" })]);

    const files = await readSharedFiles();
    expect(files[0].name).toBe(name);
    expect(files[0].type).toBe("image/jpeg");
    expect(await files[0].text()).toBe("data");
  });

  test("returns an empty array when the inbox is empty", async () => {
    expect(await readSharedFiles()).toEqual([]);
  });

  test("writes an empty manifest for an empty file list", async () => {
    await writeSharedFiles([]);

    expect(storedEntries()).toHaveLength(1);
    expect(await readSharedFiles()).toEqual([]);
  });

  test("clears file entries and the manifest", async () => {
    await writeSharedFiles([new File(["bytes"], "photo.jpg", { type: "image/jpeg" })]);

    await clearSharedFiles();

    expect(inbox.stores.has(SHARE_CACHE)).toBe(false);
    expect(await readSharedFiles()).toEqual([]);
  });
});
