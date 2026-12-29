import { expect, test, type Page } from "@playwright/test";

type SeedPhoto = {
  id: string;
  embedding: number[];
  createdAt: number;
  takenAt?: number;
  camera?: string;
  gps?: { latitude: number; longitude: number };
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
              ...(entry.gps === undefined ? {} : { gps: entry.gps }),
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

type SeedPerson = {
  id: string;
  name: string;
  members: string[];
};

/** Writes named people straight into the shared v6 database. */
function seedPeople(page: Page, people: SeedPerson[]): Promise<void> {
  return page.evaluate(
    (entries) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync");
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("people", "readwrite");
          const store = tx.objectStore("people");
          for (const entry of entries) {
            store.put({
              id: entry.id,
              name: entry.name,
              centroid: Int8Array.from([127, 0]),
              members: entry.members,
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
    people,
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

const localTime = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute).getTime();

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

test.describe("library events view", () => {
  test("groups a midnight-crossing evening, narrows it with filters and restores the day timeline", async ({
    page,
  }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();

    const eveFirst = localTime(2023, 12, 31, 23, 0);
    const eveSecond = localTime(2023, 12, 31, 23, 40);
    const newYear = localTime(2024, 1, 1, 1, 30);
    const nearby = { latitude: 55.7558, longitude: 37.6173 };
    const distant = { latitude: 55.85, longitude: 37.6173 };

    await seedLibrary(page, [
      {
        id: "eve1",
        embedding: [127, 0, 0, 0],
        createdAt: 5,
        takenAt: eveFirst,
        gps: nearby,
      },
      {
        id: "eve2",
        embedding: [0, 127, 0, 0],
        createdAt: 4,
        takenAt: eveSecond,
        gps: nearby,
      },
      {
        id: "ny1",
        embedding: [0, 0, 127, 0],
        createdAt: 3,
        takenAt: newYear,
        gps: nearby,
      },
      {
        id: "later",
        embedding: [0, 0, 0, 127],
        createdAt: 2,
        takenAt: newYear + 8 * 60 * 60 * 1000,
        gps: distant,
      },
      { id: "undated", embedding: [127, 127, 0, 0], createdAt: 1 },
    ]);
    await page.reload();
    await expect(page.getByText("5 photos", { exact: true })).toBeVisible();

    const eventsToggle = page.getByRole("button", { name: "Events", exact: true });
    const duplicatesToggle = page.getByRole("button", { name: "Duplicates" });
    await eventsToggle.click();
    await expect(eventsToggle).toHaveAttribute("aria-pressed", "true");
    await expect(duplicatesToggle).toHaveAttribute("aria-pressed", "false");

    const newYearCard = page.getByRole("region", { name: "Dec 31, 2023 – Jan 1, 2024" });
    await expect(newYearCard).toHaveCount(1);
    await expect(newYearCard.getByText("3 photos", { exact: true })).toBeVisible();
    await expect(newYearCard.getByText("later.jpg")).toHaveCount(0);
    await expect(newYearCard.getByText("undated.jpg")).toHaveCount(0);
    await expect(page.locator(".library-card")).toHaveCount(1);

    await newYearCard.getByRole("button", { name: "Open event" }).click();
    await expect(page.locator(".library-card")).toHaveCount(3);
    await expect(page.getByText("eve1.jpg")).toBeVisible();
    await expect(page.getByText("eve2.jpg")).toBeVisible();
    await expect(page.getByText("ny1.jpg")).toBeVisible();
    await expect(page.getByText("later.jpg")).toHaveCount(0);
    await expect(page.getByText("undated.jpg")).toHaveCount(0);

    await page.getByRole("button", { name: "All events" }).click();
    await expect(newYearCard).toBeVisible();
    await expect(page.locator(".library-card")).toHaveCount(1);

    await page.getByLabel("Year").selectOption("2023");
    await expect(
      page
        .getByRole("region", { name: "December 31, 2023" })
        .getByText("2 photos", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Dec 31, 2023 – Jan 1, 2024" })).toHaveCount(0);

    await page.getByLabel("Year").selectOption("2024");
    const januaryEvents = page.getByRole("region", { name: "January 1, 2024" });
    await expect(januaryEvents).toHaveCount(2);
    await expect(januaryEvents.first().getByText("1 photo", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "December 31, 2023" })).toHaveCount(0);
    await page.getByLabel("Year").selectOption("all");

    await eventsToggle.click();
    await expect(eventsToggle).toHaveAttribute("aria-pressed", "false");
    await expect(
      page.getByRole("heading", { name: "December 31, 2023", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "January 1, 2024", exact: true })).toBeVisible();
    await expect(page.locator(".library-card")).toHaveCount(5);

    expect(apiRequests).toEqual([]);
  });

  test("keeps undated photos visible when no events can be formed", async ({ page }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();
    await seedLibrary(page, [
      { id: "undated-1", embedding: [127, 0, 0, 0], createdAt: 2 },
      { id: "undated-2", embedding: [0, 127, 0, 0], createdAt: 1 },
    ]);
    await page.reload();
    await expect(page.getByText("2 photos", { exact: true })).toBeVisible();

    const eventsToggle = page.getByRole("button", { name: "Events", exact: true });
    await eventsToggle.click();
    await expect(eventsToggle).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByText("Photos without a capture date aren't grouped into events."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Open event" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Undated" })).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Undated" })).toBeVisible();
    await expect(page.locator(".library-card")).toHaveCount(2);

    expect(apiRequests).toEqual([]);
  });

  test("shows named people on event cards without opening the People panel", async ({ page }) => {
    const apiRequests = watchApi(page);

    await page.goto("/library");
    await expect(page.getByText("No indexed photos yet.", { exact: false })).toBeVisible();

    await seedLibrary(page, [
      {
        id: "son1",
        embedding: [127, 0, 0, 0],
        createdAt: 2,
        takenAt: localTime(2023, 12, 31, 23, 0),
      },
      {
        id: "son2",
        embedding: [0, 127, 0, 0],
        createdAt: 1,
        takenAt: localTime(2024, 1, 1, 1, 30),
      },
    ]);
    await seedPeople(page, [{ id: "son", name: "Son", members: ["son1#0"] }]);
    await page.reload();
    await expect(page.getByText("2 photos", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Events", exact: true }).click();

    const eventCard = page.getByRole("region", { name: "Dec 31, 2023 – Jan 1, 2024" });
    await expect(eventCard).toHaveCount(1);
    await expect(eventCard.getByText("2 photos", { exact: true })).toBeVisible();
    await expect(eventCard.getByText("Son", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "People", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    expect(apiRequests).toEqual([]);
  });
});
