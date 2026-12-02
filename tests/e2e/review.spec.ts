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
    await expect(
      page.getByText("sorted: 0 · skipped: 0 · errors: 0 · review: 1").first(),
    ).toBeVisible({ timeout: 300_000 });

    // Set the hint after sorting so the fixture's uncertain result stays stable.
    const hintText = "vintage cars, not modern traffic";
    const hint = page.getByRole("textbox", { name: "Hint for food" });
    await hint.fill(hintText);
    await hint.press("Tab");

    const nav = page.getByRole("navigation", { name: "App navigation" });
    const reviewLink = nav.getByRole("link", { name: "Review" });
    await expect(reviewLink).toBeVisible();
    await reviewLink.click();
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
});
