import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const ZIP_FIXTURE = fileURLToPath(new URL("../fixtures/photos.zip", import.meta.url));

test.describe("review workflow", () => {
  test("a guest assigns a category and downloads a rebuilt ZIP with no /api calls", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");
    // First run downloads MobileCLIP (~145 MB) and the ONNX WASM runtime.
    test.setTimeout(360_000);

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

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await page.locator('input[accept=".zip,application/zip"]').setInputFiles(ZIP_FIXTURE);
    await expect(
      page.getByText("sorted: 0 · skipped: 0 · errors: 0 · review: 1").first(),
    ).toBeVisible({ timeout: 300_000 });

    const reviewLink = page
      .getByRole("navigation", { name: "App navigation" })
      .getByRole("link", { name: "Review" });
    await expect(reviewLink).toBeVisible();
    await reviewLink.click();
    await expect(page).toHaveURL(/\/review$/);
    await expect(page.getByRole("heading", { name: "Review uncertain photos" })).toBeVisible();

    const row = page.locator("main li").filter({ hasText: "photo.jpg" });
    await expect(row).toBeVisible();
    await expect(page.getByText("1 photo to review")).toBeVisible();

    await row.getByRole("button").first().click();
    await expect(row.getByText("Exact score:")).toBeVisible();

    const category = row.getByRole("combobox", { name: "Category for photo.jpg" });
    expect(await category.locator("option").count()).toBeGreaterThan(1);
    await category.selectOption({ index: 1 });

    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Save & rebuild ZIP" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.zip$/);

    const reportPromise = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export report.csv" }).click();
    const report = await reportPromise;
    expect(report.suggestedFilename()).toBe("review-report.csv");

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
