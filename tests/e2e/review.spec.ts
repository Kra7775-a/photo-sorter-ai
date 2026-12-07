import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

const ZIP_FIXTURE = fileURLToPath(new URL("../fixtures/photos.zip", import.meta.url));
const PHOTO_FIXTURE = fileURLToPath(new URL("../fixtures/photo.jpg", import.meta.url));

type SeedData = {
  archiveBase64: string;
  imageBase64: string;
};

type SeededWindow = Window & { reviewSeedReady?: Promise<boolean> };

/** Seed one uncertain item so the review round trip no longer depends on model confidence. */
async function seedReviewItem(page: Page): Promise<void> {
  const [archive, image] = await Promise.all([readFile(ZIP_FIXTURE), readFile(PHOTO_FIXTURE)]);
  const seedData: SeedData = {
    archiveBase64: archive.toString("base64"),
    imageBase64: image.toString("base64"),
  };

  await page.evaluate(
    ({ archiveBase64, imageBase64 }: SeedData) =>
      new Promise<void>((resolve, reject) => {
        const toBlob = (base64: string, type: string): Blob => {
          const binary = atob(base64);
          const bytes = new Uint8Array(binary.length);
          for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index);
          }
          return new Blob([bytes], { type });
        };
        const request = indexedDB.open("photo-sorter-sync", 3);
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(["reviewItems", "reviewArchives"], "readwrite");
          tx.objectStore("reviewItems").put({
            id: "round-trip-seed",
            runId: "round-trip-run",
            source: "photo.jpg",
            archivedName: "review/photo.jpg",
            candidate: "nature",
            runnerUp: "people",
            score: 0.42,
            margin: 0.03,
            embedding: [1, 0],
            image: toBlob(imageBase64, "image/jpeg"),
            category: null,
            createdAt: Date.now() + 1000,
          });
          tx.objectStore("reviewArchives").put(
            toBlob(archiveBase64, "application/zip"),
            "round-trip-run",
          );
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
    seedData,
  );
}

/** Seed one 70% and one 30% item so the bulk threshold can be tested without the model. */
async function seedConfidenceQueue(page: Page): Promise<void> {
  const [archive, image] = await Promise.all([readFile(ZIP_FIXTURE), readFile(PHOTO_FIXTURE)]);
  const seedData: SeedData = {
    archiveBase64: archive.toString("base64"),
    imageBase64: image.toString("base64"),
  };

  await page.addInitScript(({ archiveBase64, imageBase64 }: SeedData) => {
    const toBlob = (base64: string, type: string): Blob => {
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new Blob([bytes], { type });
    };
    const runId = "confidence-run";
    const photo = toBlob(imageBase64, "image/jpeg");
    const zip = toBlob(archiveBase64, "application/zip");
    const item = (id: string, score: number, embedding: number[], createdAt: number) => ({
      id,
      runId,
      source: `${id}.jpg`,
      archivedName: `review/${id}.jpg`,
      candidate: "nature",
      runnerUp: "people",
      score,
      margin: 0.2,
      embedding,
      image: photo,
      category: null,
      createdAt,
    });
    const items = [item("high", 0.7, [1, 0], 1000), item("low", 0.3, [0, 1], 1001)];

    (window as SeededWindow).reviewSeedReady = new Promise((resolve, reject) => {
      const request = indexedDB.open("photo-sorter-sync", 2);
      let seededInUpgrade = false;

      request.onupgradeneeded = () => {
        const db = request.result;
        const tx = request.transaction as IDBTransaction;
        if (!db.objectStoreNames.contains("runs")) {
          db.createObjectStore("runs", { keyPath: "clientRunId" });
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings");
        }
        if (!db.objectStoreNames.contains("outbox")) {
          db.createObjectStore("outbox");
        }
        if (!db.objectStoreNames.contains("reviewItems")) {
          db.createObjectStore("reviewItems", { keyPath: "id" }).createIndex("byRun", "runId");
        }
        if (!db.objectStoreNames.contains("reviewArchives")) {
          db.createObjectStore("reviewArchives");
        }
        for (const entry of items) {
          tx.objectStore("reviewItems").put(entry);
        }
        tx.objectStore("reviewArchives").put(zip, runId);
        seededInUpgrade = true;
      };

      request.onerror = () => reject(new Error(String(request.error ?? "open failed")));
      request.onsuccess = () => {
        const db = request.result;
        if (seededInUpgrade) {
          db.close();
          resolve(true);
          return;
        }
        const tx = db.transaction(["reviewItems", "reviewArchives"], "readwrite");
        for (const entry of items) {
          tx.objectStore("reviewItems").put(entry);
        }
        tx.objectStore("reviewArchives").put(zip, runId);
        tx.oncomplete = () => {
          db.close();
          resolve(true);
        };
        tx.onerror = () => {
          db.close();
          reject(new Error(String(tx.error ?? "seed failed")));
        };
      };
    });
  }, seedData);
}

type StoredReviewState = {
  categories: Record<string, string | null>;
  corrections: number;
};

function storedReviewState(page: Page): Promise<StoredReviewState> {
  return page.evaluate(
    () =>
      new Promise<StoredReviewState>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync", 3);
        request.onerror = () => reject(new Error(String(request.error ?? "open failed")));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(["reviewItems", "corrections"], "readonly");
          const items = tx.objectStore("reviewItems").getAll();
          const corrections = tx.objectStore("corrections").count();
          tx.oncomplete = () => {
            const categories: Record<string, string | null> = {};
            for (const entry of items.result as Array<{ id: string; category: string | null }>) {
              categories[entry.id] = entry.category;
            }
            resolve({ categories, corrections: corrections.result });
            db.close();
          };
          tx.onerror = () => {
            db.close();
            reject(new Error(String(tx.error ?? "read failed")));
          };
        };
      }),
  );
}

function watchApiAndConsole(page: Page) {
  const apiRequests: string[] = [];
  const consoleErrors: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    // Hugging Face also serves /api/...; only the app origin counts here.
    if (url.origin === "http://localhost:3000" && url.pathname.startsWith("/api/")) {
      apiRequests.push(request.url());
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  return { apiRequests, consoleErrors };
}

test.describe("review workflow", () => {
  test("a guest's hint and correction survive the round trip with no /api calls", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");
    // First run downloads MobileCLIP (~145 MB) and the ONNX WASM runtime.
    test.setTimeout(360_000);

    const { apiRequests, consoleErrors } = watchApiAndConsole(page);

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();

    await page.locator('input[accept=".zip,application/zip"]').setInputFiles(ZIP_FIXTURE);
    await expect(page.getByText("sorted: 1 · skipped: 0 · errors: 0").first()).toBeVisible({
      timeout: 300_000,
    });
    // The fixture is filed confidently under MIN_CONFIDENCE 0.55, so seed an
    // uncertain item to keep the review round trip covered.
    await seedReviewItem(page);
    await page.reload();
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();

    // Set the hint after sorting so the seeded result stays stable. Wait for
    // the category store to populate the rows before editing one.
    const hintText = "vintage cars, not modern traffic";
    await expect(page.getByRole("textbox", { name: "Hint for transport" })).toBeVisible();
    const hint = page.getByRole("textbox", { name: "Hint for food" });
    await hint.fill(hintText);
    await hint.press("Tab");
    // A full page navigation would cancel the pending IndexedDB write.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<string | undefined>((resolve, reject) => {
              const request = indexedDB.open("photo-sorter-sync", 3);
              request.onerror = () => reject(new Error(String(request.error ?? "open failed")));
              request.onsuccess = () => {
                const db = request.result;
                const get = db
                  .transaction("categories", "readonly")
                  .objectStore("categories")
                  .get("food");
                get.onsuccess = () => {
                  resolve((get.result as { hint?: string } | undefined)?.hint);
                  db.close();
                };
                get.onerror = () => reject(new Error(String(get.error ?? "read failed")));
              };
            }),
        ),
      )
      .toBe(hintText);

    // The Review nav link only appears after an in-memory uncertain sort; the
    // seeded item is loaded by /review directly.
    const nav = page.getByRole("navigation", { name: "App navigation" });
    await page.goto("/review");
    await expect(page).toHaveURL(/\/review$/);
    await expect(page.getByRole("heading", { name: "Review uncertain photos" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Group similar photos" })).toBeChecked();

    const row = page.locator("main li").filter({ hasText: "photo.jpg" });
    await expect(row).toBeVisible();
    await expect(page.getByText("1 photo to review")).toBeVisible();

    await row.getByRole("button").first().click();
    await expect(row.getByText("Exact score:")).toBeVisible();

    const candidateText = await row.locator("dd").first().textContent();
    const candidate = candidateText?.trim() ?? "";
    expect(candidate).not.toBe("");
    const category = row.getByRole("combobox", { name: "Category for photo.jpg" });
    const options = await category
      .locator("option")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLOptionElement).value).filter(Boolean),
      );
    expect(options.length).toBeGreaterThan(1);
    // Pick a real category different from the suggestion so a correction is recorded.
    const chosen = options.find((option) => option !== candidate);
    expect(chosen).toBeDefined();
    await category.selectOption(chosen!);

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save & rebuild ZIP" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.zip$/);

    const reportPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export report.csv" }).click();
    const report = await reportPromise;
    expect(report.suggestedFilename()).toBe("review-report.csv");

    // Coming back to /app refreshes insights from the local correction store.
    await nav.getByRole("link", { name: "Sorter" }).click();
    await expect(page).toHaveURL(/\/app$/);
    const insights = page
      .locator("main")
      .getByRole("heading", { name: "Category insights" })
      .locator("..");
    await expect(insights).toBeVisible();
    await expect(
      insights.getByText(`${chosen}: photos suggested as ${candidate} were moved here`, {
        exact: false,
      }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Hint for food" })).toHaveValue(hintText);

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("a seeded cluster assigns one category without touching a resolved item", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");

    const { apiRequests, consoleErrors } = watchApiAndConsole(page);
    const [archive, image] = await Promise.all([readFile(ZIP_FIXTURE), readFile(PHOTO_FIXTURE)]);
    const seedData: SeedData = {
      archiveBase64: archive.toString("base64"),
      imageBase64: image.toString("base64"),
    };

    // Seed before the app boots. Writing inside the version-2 upgrade transaction
    // commits the rows before ReviewPage can open the same database and read them.
    await page.addInitScript(({ archiveBase64, imageBase64 }: SeedData) => {
      const toBlob = (base64: string, type: string): Blob => {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return new Blob([bytes], { type });
      };
      const blob = toBlob(imageBase64, "image/jpeg");
      const zip = toBlob(archiveBase64, "application/zip");
      const runId = "seeded-run";
      const item = (
        id: string,
        source: string,
        embedding: number[],
        category: string | null,
        createdAt: number,
      ) => ({
        id,
        runId,
        source,
        archivedName: `review/${source}`,
        candidate: "nature",
        runnerUp: "people",
        score: 0.42,
        margin: 0.03,
        embedding,
        image: blob,
        category,
        createdAt,
      });
      const items = [
        item("similar-1", "beach-1.jpg", [1, 0], null, 1000),
        item("similar-2", "beach-2.jpg", [0.99, 0.01], null, 1001),
        item("resolved-1", "city.jpg", [0, 1], "city", 1002),
      ];

      (window as SeededWindow).reviewSeedReady = new Promise((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync", 2);
        let seededInUpgrade = false;

        request.onupgradeneeded = () => {
          const db = request.result;
          const tx = request.transaction as IDBTransaction;
          if (!db.objectStoreNames.contains("runs")) {
            db.createObjectStore("runs", { keyPath: "clientRunId" });
          }
          if (!db.objectStoreNames.contains("settings")) {
            db.createObjectStore("settings");
          }
          if (!db.objectStoreNames.contains("outbox")) {
            db.createObjectStore("outbox");
          }
          if (!db.objectStoreNames.contains("reviewItems")) {
            const store = db.createObjectStore("reviewItems", { keyPath: "id" });
            store.createIndex("byRun", "runId");
          }
          if (!db.objectStoreNames.contains("reviewArchives")) {
            db.createObjectStore("reviewArchives");
          }
          const store = tx.objectStore("reviewItems");
          for (const entry of items) {
            store.put(entry);
          }
          tx.objectStore("reviewArchives").put(zip, runId);
          seededInUpgrade = true;
        };

        request.onerror = () => reject(new Error(String(request.error ?? "open failed")));
        request.onsuccess = () => {
          const db = request.result;
          if (seededInUpgrade) {
            db.close();
            resolve(true);
            return;
          }
          const tx = db.transaction(["reviewItems", "reviewArchives"], "readwrite");
          const store = tx.objectStore("reviewItems");
          for (const entry of items) {
            store.put(entry);
          }
          tx.objectStore("reviewArchives").put(zip, runId);
          tx.oncomplete = () => {
            db.close();
            resolve(true);
          };
          tx.onerror = () => {
            db.close();
            reject(new Error(String(tx.error ?? "seed failed")));
          };
        };
      });
    }, seedData);

    await page.goto("/review");
    await page.evaluate(() => (window as SeededWindow).reviewSeedReady);

    await expect(page.getByRole("switch", { name: "Group similar photos" })).toBeChecked();
    await expect(page.getByText("2 similar photos")).toBeVisible();
    await expect(page.getByText("Cluster c-0")).toBeVisible();
    await expect(page.getByText("3 photos to review")).toBeVisible();

    const first = page.locator("main li").filter({ hasText: "beach-1.jpg" });
    const second = page.locator("main li").filter({ hasText: "beach-2.jpg" });
    const resolvedRow = page.locator("main li").filter({ hasText: "city.jpg" });
    const categoryOf = (row: ReturnType<typeof page.locator>, name: string) =>
      row.getByRole("combobox", { name: `Category for ${name}` });

    expect(await categoryOf(first, "beach-1.jpg").inputValue()).toBe("");
    expect(await categoryOf(second, "beach-2.jpg").inputValue()).toBe("");
    expect(await categoryOf(resolvedRow, "city.jpg").inputValue()).toBe("city");

    await page.getByRole("combobox", { name: "Assign all to…" }).selectOption({ label: "people" });

    expect(await categoryOf(first, "beach-1.jpg").inputValue()).toBe("people");
    expect(await categoryOf(second, "beach-2.jpg").inputValue()).toBe("people");
    expect(await categoryOf(resolvedRow, "city.jpg").inputValue()).toBe("city");

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save & rebuild ZIP" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.zip$/);

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("bulk accept resolves only suggestions above 50% and records no correction", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");

    const { apiRequests, consoleErrors } = watchApiAndConsole(page);
    await seedConfidenceQueue(page);
    await page.goto("/review");
    await page.evaluate(() => (window as SeededWindow).reviewSeedReady);

    await expect(page.getByText("2 photos to review")).toBeVisible();
    await expect(page.getByText("0 of 2 decided")).toBeVisible();
    const accept = page.getByRole("button", { name: "Accept suggestions above 50% (1)" });
    await expect(accept).toHaveText("Accept suggestions above 50% (1)");

    await accept.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Accept 1 suggestions?" })).toBeVisible();
    await expect(dialog).toContainText("50%");
    await expect(dialog).toContainText("changed here");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("0 of 2 decided")).toBeVisible();

    await accept.click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
    await expect(page.getByText("1 of 2 decided")).toBeVisible();
    await expect(accept).toHaveCount(0);

    const high = page.locator("main li").filter({ hasText: "high.jpg" });
    const low = page.locator("main li").filter({ hasText: "low.jpg" });
    expect(await high.getByRole("combobox", { name: "Category for high.jpg" }).inputValue()).toBe(
      "nature",
    );
    expect(await low.getByRole("combobox", { name: "Category for low.jpg" }).inputValue()).toBe("");

    // Arrow keys move through the visible row buttons; Enter/Space stay native.
    await low.locator("[data-review-row]").focus();
    await low.locator("[data-review-row]").press("ArrowRight");
    await expect(high.locator("[data-review-row]")).toBeFocused();

    await expect
      .poll(() => storedReviewState(page))
      .toEqual({ categories: { high: "nature", low: null }, corrections: 0 });
    const finalState = await storedReviewState(page);
    expect(finalState.corrections).toBe(0);

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
