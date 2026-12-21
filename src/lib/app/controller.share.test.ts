import { describe, expect, mock, test } from "bun:test";

import { harness } from "./controller.test-helpers";
import { consumeSharedInbox } from "./shared-import";
import type { SharedFileDeps } from "./types";

function inbox(files: File[], events: string[] = []) {
  const readSharedFiles = mock<NonNullable<SharedFileDeps["readSharedFiles"]>>(async () => {
    events.push("read");
    return files;
  });
  const clearSharedFiles = mock<NonNullable<SharedFileDeps["clearSharedFiles"]>>(async () => {
    events.push("clear");
  });
  return { readSharedFiles, clearSharedFiles };
}

describe("consumeSharedFiles", () => {
  test("an empty share inbox is a no-op", async () => {
    const shared = inbox([]);
    const h = harness({ sharedInbox: shared });

    await h.app.start();
    expect(await h.app.consumeSharedFiles()).toBe(0);

    expect(shared.readSharedFiles).toHaveBeenCalledTimes(1);
    expect(shared.clearSharedFiles).not.toHaveBeenCalled();
    expect(h.classify).not.toHaveBeenCalled();
  });

  test("shared photos are imported with current labels, then the inbox is cleared", async () => {
    const events: string[] = [];
    const photos = [new File(["one"], "a.jpg", { type: "image/jpeg" })];
    const shared = inbox(photos, events);
    const h = harness({ sharedInbox: shared });
    h.classify.mockImplementation(async () => {
      events.push("classify");
      return { scores: [], ms: 1, embedding: [1, 0] };
    });

    await h.app.start();
    h.app.updateLabels("cats\n dogs ");
    expect(await h.app.consumeSharedFiles()).toBe(1);

    expect(events).toEqual(["read", "classify", "clear"]);
    expect(h.classify).toHaveBeenCalledWith(photos[0], ["cats", "dogs"], undefined, {});
    expect(h.last().sorter.items.map((item) => item.name)).toEqual(["a.jpg"]);
  });

  test("a rejected import is reported, keeps the inbox, and returns zero", async () => {
    const clearSharedFiles = mock(async () => undefined);
    const errors = { record: null as string | null };
    const emit = mock(() => undefined);

    const imported = await consumeSharedInbox(
      {
        readSharedFiles: async () => [new File(["one"], "a.jpg", { type: "image/jpeg" })],
        clearSharedFiles,
      },
      errors,
      async () => {
        throw new Error("import failed");
      },
      emit,
    );

    expect(imported).toBe(0);
    expect(errors.record).toBe("import failed");
    expect(clearSharedFiles).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  test("a failed inbox read is reported and returns zero", async () => {
    const shared = inbox([]);
    shared.readSharedFiles.mockImplementation(async () => {
      throw new Error("cache unavailable");
    });
    const h = harness({ sharedInbox: shared });

    await h.app.start();
    expect(await h.app.consumeSharedFiles()).toBe(0);

    expect(h.last().recordError).toBe("cache unavailable");
    expect(shared.clearSharedFiles).not.toHaveBeenCalled();
  });

  test("a failed inbox clear is reported after the import attempt", async () => {
    const shared = inbox([new File(["one"], "a.jpg", { type: "image/jpeg" })]);
    shared.clearSharedFiles.mockImplementation(async () => {
      throw new Error("cache locked");
    });
    const h = harness({ sharedInbox: shared });

    await h.app.start();
    expect(await h.app.consumeSharedFiles()).toBe(1);

    expect(h.classify).toHaveBeenCalledTimes(1);
    expect(h.last().recordError).toBe("cache locked");
  });
});
