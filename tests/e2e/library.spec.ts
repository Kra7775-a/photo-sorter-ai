import { expect, test, type Page } from "@playwright/test";

type SeedPhoto = {
  id: string;
  embedding: number[];
  createdAt: number;
  takenAt?: number;
  camera?: string;
};

/**
 * Writes records straight into the local photo index. The page must have been
 * opened once so the app has created the shared database and its stores.
 */
function seedLibrary(page: Page, photos: SeedPhoto[]): Promise<void> {
  return page.evaluate(
    (entries) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync");
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("photoIndex", "readwrite");
          const store = tx.objectStore("photoIndex");
          for (const entry of entries) {
            store.put({
              id: entry.id,
              runId: "e2e-run",
              source: `${entry.id}.jpg`,
              archivedName: `nature/${entry.id}.jpg`,
              category: "nature",
              status: "sorted",
              score: 0.9,
              embedding: Int8Array.from(entry.embedding),
              createdAt: entry.createdAt,
              ...(entry.takenAt === undefined ? {} : { takenAt: entry.takenAt }),
              ...(entry.camera === undefined ? {} : { camera: entry.camera }),
            });
          }
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error ?? new Error("seed failed"));
          };
        };
      }),
    photos,
  );
}

function watchApi(page: Page): string[] {
  const apiRequests: string[] = [];
  // Hugging Face also serves /api/... paths; only the app origin counts.
  const appOrigin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === appOrigin && url.pathname.startsWith("/api/")) {
      apiRequests.push(request.url());
    }
  });
  return apiRequests;
}

const localTime = (year: number, month: number, day: number): number =>
  new Date(year, month - 1, day, 12).getTime();

test.describe("library duplicates view", () => {
  test("groups similar photos, respects filters and toggles back to the timeline", async ({
    page,
  }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();

    await seedLibrary(page, [
      {
        id: "original",
        embedding: [127, 0, 0, 0],
        createdAt: 3,
        takenAt: localTime(2025, 6, 1),
        camera: "Pixel 8",
      },
      {
        id: "copy",
        embedding: [127, 0, 0, 0],
        createdAt: 2,
        takenAt: localTime(2025, 6, 1),
        camera: "Pixel 8",
      },
      {
        id: "other",
        embedding: [0, 127, 0, 0],
        createdAt: 1,
        takenAt: localTime(2024, 6, 1),
        camera: "Canon EOS",
      },
    ]);
    await page.reload();

    await expect(page.getByText("3 photos", { exact: true })).toBeVisible();
    const toggle = page.getByRole("button", { name: "Duplicates" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("heading", { name: "2 similar photos" })).toBeVisible();
    // Only the cluster's two members render; the unrelated photo is left out.
    await expect(page.getByText("No thumbnail")).toHaveCount(2);

    // The year filter narrows the clusters instead of being disabled.
    await page.getByLabel("Year").selectOption("2024");
    await expect(page.getByRole("heading", { name: /similar photos/ })).toHaveCount(0);
    await expect(page.getByText("No duplicate photos found.", { exact: false })).toBeVisible();
    await page.getByLabel("Year").selectOption("all");
    await expect(page.getByRole("heading", { name: "2 similar photos" })).toBeVisible();

    // Toggling off restores the normal timeline with every photo.
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("heading", { name: /similar photos/ })).toHaveCount(0);
    await expect(page.getByText("No thumbnail")).toHaveCount(3);

    expect(apiRequests).toEqual([]);
  });

  test("shows an explicit empty state when nothing looks alike", async ({ page }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    // Wait for the app to create the shared database before seeding into it.
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();
    await seedLibrary(page, [
      { id: "left", embedding: [127, 0, 0, 0], createdAt: 2 },
      { id: "right", embedding: [0, 127, 0, 0], createdAt: 1 },
    ]);
    await page.reload();

    await page.getByRole("button", { name: "Duplicates" }).click();

    await expect(page.getByText("No duplicate photos found.", { exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { name: /similar photos/ })).toHaveCount(0);
    expect(apiRequests).toEqual([]);
  });
});
