import { expect, test, type Page } from "@playwright/test";

type SeedPhoto = {
  id: string;
  createdAt: number;
  takenAt?: number;
  camera?: string;
};

type SeedFace = {
  photoId: string;
  embeddings: number[][];
};

type SeedPerson = {
  id: string;
  name: string;
  centroid: number[];
  members: string[];
};

/**
 * Writes photos with a generated thumbnail into the local index. The page must
 * have been opened once so the app has created the shared database and stores.
 */
function seedLibrary(page: Page, photos: SeedPhoto[]): Promise<void> {
  return page.evaluate(async (entries) => {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    canvas.getContext("2d")?.fillRect(0, 0, 16, 16);
    const thumbnail = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );

    await new Promise<void>((resolve, reject) => {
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
            embedding: Int8Array.from([127, 0, 0, 0]),
            createdAt: entry.createdAt,
            ...(thumbnail === null ? {} : { thumbnail }),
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
    });
  }, photos);
}

/** Writes face records and named people into the shared v6 database. */
function seedFaces(page: Page, faces: SeedFace[], people: SeedPerson[]): Promise<void> {
  return page.evaluate(
    ({ faces: faceEntries, people: personEntries }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync");
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(["faces", "people"], "readwrite");
          const faceStore = tx.objectStore("faces");
          for (const entry of faceEntries) {
            faceStore.put({
              photoId: entry.photoId,
              runId: "e2e-run",
              faces: entry.embeddings.map((embedding) => ({
                box: { x: 0, y: 0, width: 10, height: 10 },
                score: 0.9,
                embedding,
              })),
              createdAt: 1,
            });
          }
          const peopleStore = tx.objectStore("people");
          for (const person of personEntries) {
            peopleStore.put({
              id: person.id,
              name: person.name,
              centroid: Int8Array.from(person.centroid),
              members: person.members,
              updatedAt: 1,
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
    { faces, people },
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

test.describe("library people view", () => {
  test("names clusters, filters by person and intersects two chips without /api", async ({
    page,
  }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    // Wait for the app to create the shared database before seeding into it.
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();

    await seedLibrary(page, [
      { id: "p1", createdAt: 4 },
      { id: "p2", createdAt: 3 },
      { id: "p3", createdAt: 2 },
      { id: "p4", createdAt: 1 },
    ]);
    await seedFaces(
      page,
      [
        { photoId: "p1", embeddings: [[127, 0]] },
        { photoId: "p2", embeddings: [[127, 0]] },
        { photoId: "p3", embeddings: [[0, 127]] },
        // One photo with both people: the only member of the intersection.
        {
          photoId: "p4",
          embeddings: [
            [127, 0],
            [0, 127],
          ],
        },
      ],
      [
        {
          id: "person-me",
          name: "Me",
          centroid: [127, 0],
          members: ["p1#0", "p2#0", "p4#0"],
        },
      ],
    );
    await page.reload();

    await expect(page.getByText("4 photos", { exact: true })).toBeVisible();
    const toggle = page.getByRole("button", { name: "People" });
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    // The seeded person is matched to its cluster; the second cluster is unnamed.
    await expect(page.getByRole("heading", { name: "Me" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Person 2" })).toBeVisible();

    const nameInput = page.getByLabel("Name for Person 2");
    await nameInput.fill("Son");
    await nameInput.blur();
    await expect(page.getByRole("heading", { name: "Son" })).toBeVisible();

    const meChip = page.getByRole("button", { name: "Me", exact: true });
    const sonChip = page.getByRole("button", { name: "Son", exact: true });

    await meChip.click();
    await expect(page.getByText("3 photos", { exact: true })).toBeVisible();
    await expect(page.getByText("p1.jpg")).toBeVisible();

    await sonChip.click();
    await expect(page.getByText("1 photo", { exact: true })).toBeVisible();
    await expect(page.getByText("p4.jpg")).toBeVisible();
    await expect(page.getByText("p1.jpg")).toHaveCount(0);

    // Dropping one chip shows that person alone again.
    await meChip.click();
    await expect(page.getByText("2 photos", { exact: true })).toBeVisible();
    await expect(page.getByText("p3.jpg")).toBeVisible();

    expect(apiRequests).toEqual([]);
  });

  test("explains how to get faces when none were detected", async ({ page }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();
    await seedLibrary(page, [{ id: "alone", createdAt: 1 }]);
    await page.reload();

    await page.getByRole("button", { name: "People" }).click();

    await expect(
      page.getByText("No faces found yet. Turn on “Detect people” before sorting a ZIP", {
        exact: false,
      }),
    ).toBeVisible();
    expect(apiRequests).toEqual([]);
  });

  test("an opt-in sort detects a real face and stores its descriptor", async ({ page }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");
    // First run downloads MobileCLIP and the local Human models.
    test.setTimeout(600_000);
    const apiRequests = watchApi(page);

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await page.getByRole("switch", { name: "Detect people" }).click();
    await expect(page.getByRole("switch", { name: "Detect people" })).toBeChecked();

    await page
      .locator('input[accept=".zip,application/zip"]')
      .setInputFiles("tests/fixtures/portrait.zip");
    await expect(page.getByRole("link", { name: /^Download / })).toBeVisible({ timeout: 540_000 });

    const stored = await page.evaluate(
      () =>
        new Promise<{ photoId: string; faceCount: number }[]>((resolve, reject) => {
          const request = indexedDB.open("photo-sorter-sync");
          request.onerror = () => reject(request.error ?? new Error("open failed"));
          request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction("faces", "readonly");
            const all = tx.objectStore("faces").getAll();
            all.onsuccess = () => {
              db.close();
              resolve(
                (all.result as { photoId: string; faces: unknown[] }[]).map((record) => ({
                  photoId: record.photoId,
                  faceCount: record.faces.length,
                })),
              );
            };
            all.onerror = () => {
              db.close();
              reject(all.error ?? new Error("read failed"));
            };
          };
        }),
    );

    expect(stored.length).toBeGreaterThan(0);
    expect(stored.some((record) => record.faceCount > 0)).toBe(true);
    expect(apiRequests).toEqual([]);
  });
});
